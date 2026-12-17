import type { Translate } from '../i18n';

/**
 * The view's keyboard shortcuts (13/12): all with Cmd — Ctrl off the Mac —
 * but Escape, which closes. In the editor, the Cmd keys never reach the page
 * first: package.json binds them while the view has the focus, and the host
 * posts each to the view (shared/shortcuts.ts). The page reads Escape itself,
 * and in the preview, with no editor around it, every key. Either way the
 * key goes out here (`emitShortcut`), to the part of the view that listens
 * for it (hooks/useShortcuts.ts). Each is shown in brackets after the name of
 * what it does, in its tooltip.
 */
export const KEYS = {
  newSession: 'N',
  settings: ',',
  cockpit: 'O',
  search: 'F',
  unfoldAll: '+',
  foldAll: '-',
  refresh: 'R',
  tidy: 'T',
  close: 'Escape',
} as const;

/** What a key press says, as much of a `KeyboardEvent` as is read. */
export interface KeyPress {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  target: unknown;
}

/** Inputs a key does not write in. */
const NOT_TYPED = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file']);

function typingIn(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const el = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  if (el.isContentEditable === true) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !(typeof el.type === 'string' && NOT_TYPED.has(el.type));
}

/** Whether the view runs on a Mac: Cmd there, Ctrl elsewhere. */
export function onMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent);
}

/**
 * The shortcut a key press stands for, or none: Escape alone, out of a field
 * — in one, it is the field's — or Cmd (Ctrl off the Mac) and a key. A digit
 * is read by its key, so AZERTY's & is 1; `=` is taken for `+`.
 */
export function shortcutOf(e: KeyPress, mac: boolean): string | undefined {
  if (e.altKey || e.repeat === true) return undefined;
  if (e.key === 'Escape') return e.metaKey || e.ctrlKey || typingIn(e.target) ? undefined : 'Escape';
  if (!(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return undefined;
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (digit !== null) return digit[1];
  if (e.key === '=') return '+';
  return e.key.length === 1 ? e.key.toUpperCase() : undefined;
}

/** What the page itself takes from a key press: in the editor, Escape only — the editor sends the rest. */
export function fromKeydown(e: KeyPress, inEditor: boolean, mac: boolean): string | undefined {
  const key = shortcutOf(e, mac);
  return inEditor && key !== 'Escape' ? undefined : key;
}

/**
 * Says whether the page has the focus — at once, then each time it comes or
 * goes (14/12). The editor never marks the sidebar focused when a click lands
 * in its page, and its Cmd keys wait on that: the host sets it from this
 * instead (host/shortcuts.ts). Returns how to stop.
 */
export function followFocus(page: EventTarget, has: () => boolean, tell: (focused: boolean) => void): () => void {
  const on = (): void => tell(true);
  const off = (): void => tell(false);
  page.addEventListener('focus', on);
  page.addEventListener('blur', off);
  tell(has());
  return () => {
    page.removeEventListener('focus', on);
    page.removeEventListener('blur', off);
  };
}

type Listener = (key: string) => boolean;
const listeners = new Set<Listener>();

/** Listens for the keys sent out; returns how to stop. */
export function onShortcut(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Sends a key to whoever listens; says whether one took it. */
export function emitShortcut(key: string): boolean {
  let taken = false;
  for (const l of [...listeners]) taken = l(key) || taken;
  return taken;
}

/** The key of the tab at `index` in its bar: the first nine are numbered from 1. */
export function tabKey(index: number): string | undefined {
  return index >= 0 && index < 9 ? String(index + 1) : undefined;
}

/** How a Cmd key is written: ⌘N on the Mac, Ctrl+N elsewhere. */
export function keyLabel(key: string, mac = onMac()): string {
  return `${mac ? '⌘' : 'Ctrl+'}${key}`;
}

/** A name with its shortcut after it, in brackets. */
export function withKey(label: string, key: string, t: Translate, mac = onMac()): string {
  return `${label} (${key === 'Escape' ? t('key.escape') : keyLabel(key, mac)})`;
}

/** How the key is said to a screen reader (`aria-keyshortcuts`). */
export function ariaKey(key: string, mac = onMac()): string {
  return key === 'Escape' ? 'Escape' : `${mac ? 'Meta' : 'Control'}+${key}`;
}

/** What a button is handed for its key (atoms/IconButton.tsx): the key, and its tooltip. */
export function shortcut(key: string, label: string, t: Translate): { key: string; tip: string } {
  return { key: ariaKey(key), tip: withKey(label, key, t) };
}
