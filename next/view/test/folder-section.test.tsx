import { describe, expect, it, vi } from 'vitest';
import type { FolderView, SessionView } from '../../src/shared/protocol';
import type { ViewCtx } from '../src/context';
import type { Dnd, Drag } from '../src/components/organisms/folder-dnd';
import { FolderSection } from '../src/components/organisms/FolderSection';
import { UNFILED } from '../src/format';
import { translator } from '../src/i18n';
import { Mounted, type HostNode } from './mini';
import { testCtx } from './ctx';
import { FOLDER_COLORS } from '../src/lib/colors';
import { renameInRow } from '../src/lib/menu-step';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');
const dragEvent = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), dataTransfer: { effectAllowed: '', setData: vi.fn(), dropEffect: '' } });

/** A folder of the sample, drawn with what is being carried — and what the drag handed back to the tab. */
function folder(id: string, carried: Drag | undefined, over: Parameters<typeof testCtx>[0] = {}) {
  const ctx = testCtx(over);
  const f: FolderView | undefined = id === UNFILED ? { id: UNFILED, name: 'Temporary', sessionIds: ctx.snapshot.unfiled } : ctx.snapshot.folders.find((x) => x.id === id);
  if (f === undefined) throw new Error(`no folder ${id}`);
  const byId = new Map<string, SessionView>(ctx.snapshot.sessions.map((s) => [s.id, s]));
  const calls: string[] = [];
  const dnd: Dnd = {
    drag: carried,
    setDrag: (d) => calls.push(`setDrag ${d === undefined ? 'none' : d.kind}`),
    landed: undefined,
    land: (slug) => calls.push(`land ${slug}`),
  };
  const m = new Mounted(() => <FolderSection ctx={ctx} f={f} byId={byId} dnd={dnd} />);
  return { ctx, m, calls };
}

const section = (m: Mounted): HostNode => m.find((n) => n.tag === 'section');
const row = (m: Mounted, id: string): HostNode => m.find((n) => n.props['data-flip'] === id);

describe('FolderSection: what a folder takes (drag and drop)', () => {
  it('files a conversation dropped on the folder at its end, in the folder', () => {
    const { ctx, m, calls } = folder('f1', { kind: 'session', id: 's2' });
    const e = dragEvent();
    m.fire(section(m), 'onDragOver', e);
    expect(e.preventDefault).toHaveBeenCalled();
    m.fire(section(m), 'onDrop', e);
    expect(ctx.acted).toEqual([{ kind: 'session.file', ids: ['s2'], folder: 'f1', order: ['s1', 's3', 's2'] }]);
    expect(calls).toEqual(['setDrag none']);
  });

  it('files it in front of the row it is dropped on', () => {
    const { ctx, m } = folder('f1', { kind: 'session', id: 's2' });
    const e = dragEvent();
    m.fire(row(m, 's3'), 'onDragOver', e);
    expect(m.find((n) => String(n.props['className']).includes('drop-line'))).toBe(row(m, 's3'));
    m.fire(row(m, 's3'), 'onDrop', e);
    expect(ctx.acted).toEqual([{ kind: 'session.file', ids: ['s2'], folder: 'f1', order: ['s1', 's2', 's3'] }]);
    // The row took it: the section under it is not asked.
    expect(e.stopPropagation).toHaveBeenCalled();
  });

  it('takes a conversation out of its folder when it is dropped on the list of no folder', () => {
    const { ctx, m } = folder(UNFILED, { kind: 'session', id: 's2' });
    m.fire(section(m), 'onDrop', dragEvent());
    expect(ctx.acted).toEqual([{ kind: 'session.file', ids: ['s2'], order: ['s4', 's2'] }]);
  });

  it('moves a folder dragged by its heading in front of the folder it is dropped on — never onto itself', () => {
    const onto = folder('f2', { kind: 'folder', id: 'f1' });
    onto.m.fire(section(onto.m), 'onDrop', dragEvent());
    expect(onto.ctx.acted).toEqual([{ kind: 'folder.move', ids: ['f1'], before: 'f2' }]);
    const own = folder('f1', { kind: 'folder', id: 'f1' });
    const e = dragEvent();
    own.m.fire(section(own.m), 'onDragOver', e);
    own.m.fire(section(own.m), 'onDrop', e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(own.ctx.acted).toEqual([]);
  });

  it('moves an artifact dragged out of another folder here, and marks where it landed — but not one of its own', () => {
    const drag: Drag = { kind: 'artifact', slug: 'a2', title: 'API error budget', from: 'f2' };
    const here = folder('f1', drag);
    here.m.fire(section(here.m), 'onDrop', dragEvent());
    expect(here.ctx.acted).toEqual([{ kind: 'artifact.folder', slug: 'a2', title: 'API error budget', folder: 'f1' }]);
    expect(here.calls).toEqual(['land a2', 'setDrag none']);
    const own = folder('f2', drag);
    own.m.fire(section(own.m), 'onDrop', dragEvent());
    expect(own.ctx.acted).toEqual([]);
  });

  it('takes nothing when nothing is carried', () => {
    const { ctx, m } = folder('f1', undefined);
    const e = dragEvent();
    m.fire(section(m), 'onDragOver', e);
    m.fire(section(m), 'onDrop', e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(ctx.acted).toEqual([]);
  });

  it('lights up while a conversation is over it, and stops when it leaves', () => {
    const { m } = folder('f1', { kind: 'session', id: 's2' });
    expect(String(section(m).props['className'])).not.toContain('drop-in');
    m.fire(section(m), 'onDragOver', dragEvent());
    expect(String(section(m).props['className'])).toContain('drop-in');
    m.fire(section(m), 'onDragLeave', { relatedTarget: null, currentTarget: { contains: () => false } });
    expect(String(section(m).props['className'])).not.toContain('drop-in');
  });
});

describe('FolderSection: its heading', () => {
  it('opens at a click on its heading', () => {
    const toggled: string[] = [];
    const { m } = folder('f1', undefined, { toggle: (k: string) => toggled.push(k) });
    m.click(m.find((n) => n.props['className'] === 'sec-btn'));
    expect(toggled).toEqual(['f1']);
  });

  it('opens the closed ones too when the folder holds only closed ones — one that unfolds onto one closed line shows nothing', () => {
    const toggled: string[] = [];
    // f3 holds two closed conversations; both it and its closed group are folded.
    const { m } = folder('f3', undefined, { isFolded: () => true, toggle: (k: string) => toggled.push(k) });
    m.click(m.find((n) => n.props['className'] === 'sec-btn'));
    expect(toggled).toEqual(['f3', 'f3:ended']);
  });

  it('leaves the closed ones alone when the folder has a live conversation', () => {
    const toggled: string[] = [];
    const { m } = folder('f2', undefined, { isFolded: (k: string) => k === 'f2' || k === 'f2:ended', toggle: (k: string) => toggled.push(k) });
    m.click(m.find((n) => n.props['className'] === 'sec-btn'));
    expect(toggled).toEqual(['f2']);
  });

  it('starts a conversation in the folder from its +, busy until the host has built it', () => {
    const tracked: [string, number | undefined][] = [];
    const track: ViewCtx['track'] = (key, p, hold) => {
      tracked.push([key, hold]);
      return p;
    };
    const { ctx, m } = folder('f1', undefined, { track });
    m.click(m.button(t('folder.newSessionIn', { name: 'Shop' })));
    expect(ctx.acted).toEqual([{ kind: 'session.new', folder: 'f1' }]);
    expect(tracked).toEqual([['new:f1', 4_000]]);
  });

  it('is dragged by its heading, and says what it carries', () => {
    const { m, calls } = folder('f1', undefined);
    const head = m.find((n) => n.tag === 'h2');
    const e = dragEvent();
    m.fire(head, 'onDragStart', e);
    expect(e.dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'Shop');
    expect(calls).toEqual(['setDrag folder']);
  });
});

describe('FolderSection: renaming and the ⋯ menu', () => {
  const open = (id = 'f1') => {
    const f = folder(id, undefined);
    f.m.click(f.m.button(t('folder.menu', { name: f.ctx.snapshot.folders.find((x) => x.id === id)?.name ?? '' })));
    return f;
  };
  const typed = (m: Mounted, v: string): void => m.fire(m.find((n) => n.tag === 'input'), 'onChange', { target: { value: v } });

  it('renames in place from its menu, and sends nothing for the same name or at Escape', () => {
    const f = open();
    f.m.click(f.m.button(t('action.rename')));
    typed(f.m, 'Store');
    f.m.fire(f.m.find((n) => n.tag === 'input'), 'onKeyDown', { key: 'Enter' });
    expect(f.ctx.acted).toEqual([{ kind: 'folder.rename', id: 'f1', name: 'Store' }]);
    expect(f.m.all((n) => n.tag === 'input')).toHaveLength(0);
    const same = open();
    same.m.click(same.m.button(t('action.rename')));
    same.m.fire(same.m.find((n) => n.tag === 'input'), 'onKeyDown', { key: 'Enter' });
    const gaveUp = open();
    gaveUp.m.click(gaveUp.m.button(t('action.rename')));
    typed(gaveUp.m, 'Other');
    gaveUp.m.fire(gaveUp.m.find((n) => n.tag === 'input'), 'onKeyDown', { key: 'Escape' });
    expect([...same.ctx.acted, ...gaveUp.ctx.acted]).toEqual([]);
  });

  it('is not dragged by its heading while its name is typed', () => {
    const f = open();
    f.m.click(f.m.button(t('action.rename')));
    expect(f.m.find((n) => n.tag === 'h2').props['draggable']).toBeUndefined();
  });

  it('starts a conversation, adds a rule, opens the rules — each closing the menu', () => {
    const f = open();
    f.m.click(f.m.button(t('folder.newSession')));
    expect(f.m.all((n) => n.props['role'] === 'menu')).toHaveLength(0);
    const g = open();
    g.m.click(g.m.button(t('folder.addRule')));
    const h = open();
    h.m.click(h.m.button(t('folder.openRules')));
    expect([...f.ctx.acted, ...g.ctx.acted, ...h.ctx.acted]).toEqual([
      { kind: 'session.new', folder: 'f1' },
      { kind: 'folder.rules', id: 'f1', mode: 'add' },
      { kind: 'folder.rules', id: 'f1', mode: 'open' },
    ]);
  });

  it('colours the folder, or takes its colour off', () => {
    const f = open();
    f.m.click(f.m.button('red'));
    f.m.click(f.m.button(t('folder.noColor')));
    expect(f.ctx.acted).toEqual([
      { kind: 'folder.color', id: 'f1', color: 'red' },
      { kind: 'folder.color', id: 'f1', color: null },
    ]);
  });

  it('asks before it deletes, saying how many conversations it holds, and deletes only on the yes', () => {
    const f = open();
    f.m.click(f.m.button(t('folder.delete')));
    expect(f.m.text()).toContain(t('folder.deleteConfirm', { name: 'Shop', n: 2 }));
    expect(f.ctx.acted).toEqual([]);
    f.m.click(f.m.button(t('action.cancel')));
    expect(f.ctx.acted).toEqual([]);
    f.m.click(f.m.button(t('folder.delete')));
    f.m.click(f.m.button(t('folder.delete')));
    expect(f.ctx.acted).toEqual([{ kind: 'folder.delete', id: 'f1' }]);
  });
});

describe('FolderSection: renamed from its right-click, on its own title line (17/12)', () => {
  it('turns its title into the field when the right-click asks it to', () => {
    const ctx = testCtx();
    const f = ctx.snapshot.folders.find((x) => x.id === 'f1');
    if (f === undefined) throw new Error('no folder f1');
    const dnd: Dnd = { drag: undefined, setDrag: () => undefined, landed: undefined, land: () => undefined };
    const m = new Mounted(() => <FolderSection ctx={ctx} f={f} byId={new Map(ctx.snapshot.sessions.map((s) => [s.id, s]))} dnd={dnd} />, { effects: true });
    const head = m.find((n) => typeof n.props['data-kv-menu'] === 'string' && String(n.props['data-kv-menu']).includes('kvnFolder'));
    const context = JSON.parse(String(head.props['data-kv-menu'])) as Record<string, unknown>;
    expect(typeof context['kvnRow']).toBe('string');
    expect(renameInRow(context)).toBe(true);
    m.render();
    expect(m.find((n) => n.tag === 'input').props['value']).toBe('Shop');
    m.unmount();
    // Gone from the page, it no longer answers.
    expect(renameInRow(context)).toBe(false);
  });
});

describe('FolderSection: a conversation’s own colour and pin (17/12)', () => {
  /** The sample, with « Write the release notes » (s3) pinned and pink. */
  function marked(mark: Partial<SessionView>) {
    const base = testCtx().snapshot;
    const snapshot = { ...base, sessions: base.sessions.map((s) => (s.id === 's3' ? { ...s, ...mark } : s)) };
    return folder('f1', undefined, { snapshot });
  }
  const rows = (m: Mounted): string[] => m.all((n) => typeof n.props['data-flip'] === 'string' && String(n.props['className']).includes('drag-row')).map((n) => String(n.props['data-flip']));
  const srow = (m: Mounted, id: string): HostNode => m.find((n) => n.props['data-session'] === id);

  it('puts a pinned conversation on top of its folder, a thin line under the last pinned one', () => {
    const { m } = marked({ pinned: true });
    expect(rows(m)).toEqual(['s3', 's1']);
    expect(m.all((n) => n.props['className'] === 'pin-split')).toHaveLength(1);
    expect(srow(m, 's3').props['data-pinned']).toBe('true');
    expect(m.all((n) => n.props['aria-label'] === t('row.pinned'))).toHaveLength(1);
  });

  it('draws no line while nothing is pinned', () => {
    const { m } = marked({});
    expect(rows(m)).toEqual(['s1', 's3']);
    expect(m.all((n) => n.props['className'] === 'pin-split')).toHaveLength(0);
  });

  it('writes the title in the conversation’s colour', () => {
    const { m } = marked({ color: 'pink' });
    const r = srow(m, 's3');
    expect(String(r.props['className'])).toContain('colored');
    expect((r.props['style'] as Record<string, string>)['--c']).toBe(FOLDER_COLORS.pink);
    expect(String(srow(m, 's1').props['className'])).not.toContain('colored');
  });

  it('tells the right-click what it has: its pin, its colour', () => {
    const { m } = marked({ pinned: true, color: 'pink' });
    expect(JSON.parse(String(srow(m, 's3').props['data-kv-menu']))).toMatchObject({ kvnSessionId: 's3', kvnListed: true, kvnPinned: true, kvnColor: 'pink' });
    const plain = JSON.parse(String(srow(m, 's1').props['data-kv-menu'])) as Record<string, unknown>;
    expect(plain).toMatchObject({ kvnListed: true });
    expect(plain).not.toHaveProperty('kvnPinned');
  });
});
