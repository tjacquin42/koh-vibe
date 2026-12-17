import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FOLDER_COLOR_IDS, type Action, type FolderColor } from '../../../../src/shared/actions';
import { menuGroups, type MenuItem as Item } from '../../../../src/shared/menus';
import type { ViewCtx } from '../../context';
import { FOLDER_COLORS } from '../../lib/colors';
import { menuBusyKey, readMenuContext } from '../../lib/menu-context';
import { renameInRow, stepPlan, type StepPlan } from '../../lib/menu-step';
import { Icon } from '../atoms/Icon';
import { Confirm, NameInput } from '../molecules/Inline';
import { Menu, MenuItem, MenuSeparator } from '../molecules/Menu';
import { Popover, type Point } from '../molecules/Popover';

interface Open {
  at: Point;
  context: Record<string, unknown>;
  groups: Item[][];
  row: HTMLElement;
}

/** A text field keeps the editor's own menu: Copy / Paste mean something there. */
const TEXT = 'input, textarea, [contenteditable="true"]';
const FOCUSABLE = 'button, [tabindex="0"]';
/** What the arrows go through: the lines, and the swatches of a colour (17/12). */
const ITEMS = '[role="menuitem"], [role="menuitemradio"]';

/** Where a right-click opens it: at the pointer — or, from the keyboard (Shift+F10), under the row. */
export function menuPoint(e: { clientX: number; clientY: number }, row: { left: number; bottom: number }): Point {
  return e.clientX === 0 && e.clientY === 0 ? { x: row.left + 12, y: row.bottom } : { x: e.clientX, y: e.clientY };
}

/** The item an arrow key (or Home, End) goes to, among `count`, from the one at `at` (-1: none has the focus) — round the ends. */
export function itemToFocus(key: string, at: number, count: number): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case 'ArrowDown':
      return (at + 1) % count;
    case 'ArrowUp':
      return at < 0 ? count - 1 : (at - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

/**
 * The right-click menu (21/11): Koh-Vibe's own, in its style and its
 * language, in place of the editor's native one. A right-click on a row
 * carrying `data-kv-menu` opens the items of its kind (shared/menus.ts) at
 * the pointer; anywhere else, nothing. The arrows move between items,
 * Escape closes it and gives the focus back to the row.
 */
export function ContextMenu({ ctx }: { ctx: ViewCtx }) {
  const [open, setOpen] = useState<Open | undefined>();
  const list = useRef<HTMLDivElement>(null);
  // The row the open menu belongs to, for `close` — which must stay one function from a render to the next.
  const owner = useRef<HTMLElement | undefined>(undefined);

  useEffect(() => {
    const onMenu = (e: MouseEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (target === null || target.closest(TEXT) !== null) return;
      e.preventDefault();
      const row = target.closest<HTMLElement>('[data-kv-menu]');
      const context = readMenuContext(row?.dataset['kvMenu']);
      const groups = context === undefined ? [] : menuGroups(context);
      if (row === null || context === undefined || groups.length === 0) {
        setOpen(undefined);
        return;
      }
      setOpen({ at: menuPoint(e, row.getBoundingClientRect()), context, groups, row });
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
  }, []);

  // The row it was opened on stays marked while it is open; the first item takes the focus.
  useEffect(() => {
    if (open === undefined) return;
    owner.current = open.row;
    open.row.classList.add('menu-on');
    // Once placed: hidden while it is measured, it cannot take the focus before.
    const frame = window.setTimeout(() => list.current?.querySelector<HTMLElement>(ITEMS)?.focus({ preventScroll: true }), 0);
    return () => {
      window.clearTimeout(frame);
      owner.current = undefined;
      open.row.classList.remove('menu-on');
    };
  }, [open]);

  const close = useCallback(() => {
    const row = owner.current;
    // Closed from the keyboard: the focus goes back where it was.
    if (row !== undefined && list.current?.contains(document.activeElement) === true) {
      (row.matches(FOCUSABLE) ? row : row.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
    }
    setOpen(undefined);
  }, []);

  if (open === undefined) return null;
  const run = (m: Item): void => {
    close();
    const done = ctx.menu(m.id, open.context);
    const key = menuBusyKey(m.id, open.context);
    if (key !== undefined) void ctx.track(key, done, 4_000);
  };
  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    // A field typed in keeps its keys.
    if (e.target instanceof HTMLInputElement) return;
    const items = [...(list.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    const at = items.findIndex((x) => x === document.activeElement);
    if (e.key === 'Tab') close();
    const to = itemToFocus(e.key, at, items.length);
    if (to === undefined) return;
    e.preventDefault();
    items[to]?.focus();
  };
  return (
    <Popover label={ctx.t('menu.label')} at={open.at} role="menu" onClose={close}>
      <div ref={list} onKeyDown={move}>
        <MenuBody key={`${open.at.x},${open.at.y}`} ctx={ctx} context={open.context} groups={open.groups} onClose={close} onRun={run} />
      </div>
    </Popover>
  );
}

/** The row a change shows on, spinning until it does: an artifact, a routine, a conversation. */
function busyKey(context: Readonly<Record<string, unknown>>): string | undefined {
  for (const k of ['kvnSlug', 'kvnRoutineId', 'kvnSessionId']) {
    const v = context[k];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

/**
 * What the menu shows (17/12): its lines — and, for one that needs more than
 * a click, what comes next in the same place: the swatches of a colour,
 * drawn under its line; a field for a name, a list of folders, a question,
 * in place of the lines. Nothing in a box of the editor. A line that needs
 * nothing more goes to the host (`onRun`).
 */
export function MenuBody({ ctx, context, groups, onClose, onRun }: { ctx: ViewCtx; context: Readonly<Record<string, unknown>>; groups: Item[][]; onClose(): void; onRun(m: Item): void }) {
  const { t } = ctx;
  const [plan, setPlan] = useState<StepPlan | undefined>();
  const french = ctx.language.toLowerCase().startsWith('fr');
  /** Closes the menu, then sends it — the row spinning until it shows. */
  const send = (a: Action | undefined, done?: string): void => {
    onClose();
    if (a === undefined) return;
    const key = busyKey(context);
    const sent = key === undefined ? ctx.act(a) : ctx.track(key, ctx.act(a));
    if (done !== undefined) void sent.then((r) => r.ok && ctx.notify(done));
  };
  if (plan?.kind === 'rename') {
    return (
      <div className="cm-step">
        <NameInput initial={plan.initial} max={plan.max} label={t('action.rename')} onDone={(name) => send(name === undefined ? undefined : plan.apply(name))} />
      </div>
    );
  }
  if (plan?.kind === 'confirm') {
    return (
      <Confirm danger={plan.danger} yes={plan.yes} no={t('action.cancel')} onYes={() => send(plan.action, plan.done)} onNo={onClose}>
        {plan.text}
      </Confirm>
    );
  }
  if (plan?.kind === 'pick') {
    return (
      <Menu label={t('menu.label')}>
        {plan.options.map((o) => (
          <MenuItem key={o.label} icon={o.current ? 'check' : 'list'} role="menuitem" onClick={() => send(o.current ? undefined : o.action)}>
            {o.label}
          </MenuItem>
        ))}
      </Menu>
    );
  }
  const line = (m: Item) => {
    if (m.step === 'color') {
      const colors = stepPlan('color', context, ctx.snapshot, t);
      if (colors?.kind !== 'color') return null;
      return <Swatches key={m.id} ctx={ctx} label={french ? m.fr : m.en} current={colors.current} onPick={(c) => send(colors.apply(c))} />;
    }
    const step = m.step;
    const next = step === undefined ? undefined : stepPlan(step, context, ctx.snapshot, t);
    const click = (): void => {
      // A rename happens on the row's own title line when it has one (17/12); in the menu otherwise.
      if (step === 'rename' && renameInRow(context)) onClose();
      else if (next === undefined) onRun(m);
      else setPlan(next);
    };
    return (
      <MenuItem key={m.id} icon={m.icon} danger={m.danger === true} role="menuitem" onClick={click}>
        {french ? m.fr : m.en}
      </MenuItem>
    );
  };
  return (
    <Menu label={t('menu.label')}>
      {groups.map((g, i) => (
        <div key={g[0]?.id ?? i} className="fm-group" role="group">
          {i > 0 && <MenuSeparator />}
          {g.map(line)}
        </div>
      ))}
    </Menu>
  );
}

/** A colour, picked in one click among swatches: the folders' palette, and none — the one it has, marked. */
function Swatches({ ctx, label, current, onPick }: { ctx: ViewCtx; label: string; current: FolderColor | undefined; onPick(color: FolderColor | null): void }) {
  return (
    <div className="cm-colors">
      <span className="cm-label">
        <Icon name="palette" /> {label}
      </span>
      <div className="swatches" role="group" aria-label={label}>
        <button type="button" role="menuitemradio" aria-checked={current === undefined} aria-label={ctx.t('folder.noColor')} className="sw none" onClick={() => onPick(null)} />
        {FOLDER_COLOR_IDS.map((c) => (
          <button key={c} type="button" role="menuitemradio" aria-checked={current === c} aria-label={c} className="sw" style={{ background: FOLDER_COLORS[c] }} onClick={() => onPick(c)} />
        ))}
      </div>
    </div>
  );
}
