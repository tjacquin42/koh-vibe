import type { Translate } from '../i18n';

/**
 * The view's keyboard shortcuts (13/12): one key each, no Cmd nor Ctrl —
 * the editor takes those before the page sees them — and live only while
 * the page has the focus and nothing is being typed. Each is shown in
 * brackets after the name of what it does, in its tooltip.
 */
export const KEYS = {
  newSession: 'N',
  settings: ',',
  cockpit: 'C',
  search: '/',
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

/** Inputs a key does not write in: a key pressed on one is still a shortcut. */
const NOT_TYPED = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file']);

function typingIn(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const el = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown };
  if (el.isContentEditable === true) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !(typeof el.type === 'string' && NOT_TYPED.has(el.type));
}

/**
 * The shortcut a key press stands for, or none. A letter is read as the
 * layout writes it; a digit by its key, Shift or not — AZERTY's digits need
 * Shift; `=` is taken for `+`, the same key without Shift.
 */
export function shortcutOf(e: KeyPress): string | undefined {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat === true || typingIn(e.target)) return undefined;
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (digit !== null) return digit[1];
  if (e.key === 'Escape') return 'Escape';
  if (e.key === '=') return '+';
  return e.key.length === 1 ? e.key.toUpperCase() : undefined;
}

/** The key of the tab at `index` in its bar: the first nine are numbered from 1. */
export function tabKey(index: number): string | undefined {
  return index >= 0 && index < 9 ? String(index + 1) : undefined;
}

/** A name with its shortcut after it, in brackets. */
export function withKey(label: string, key: string, t: Translate): string {
  return `${label} (${key === 'Escape' ? t('key.escape') : key})`;
}

/** What a button is handed for its key (atoms/IconButton.tsx): the key, and its tooltip. */
export function shortcut(key: string, label: string, t: Translate): { key: string; tip: string } {
  return { key, tip: withKey(label, key, t) };
}
