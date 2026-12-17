import type { Surface } from './protocol';

/**
 * The views' keyboard shortcuts (13/12), all with Cmd — Ctrl off the Mac.
 * The editor sees those keys before a page does, so they are bound in
 * package.json, live only while the view that answers them has the focus
 * (host/shortcuts.ts): the command posts the key to that view (protocol.ts
 * `shortcut`), which runs what it stands for. Elsewhere, Cmd+N and the others
 * keep their meaning. Escape stays a plain key, read by the page itself.
 */
export const SHORTCUT_KEYS = ['N', ',', 'O', 'F', '-', '+', 'T', 'R', '1', '2', '3', '4', '5'] as const;
export type ShortcutKey = (typeof SHORTCUT_KEYS)[number];

export function isShortcutKey(v: unknown): v is ShortcutKey {
  return SHORTCUT_KEYS.some((k) => k === v);
}

const DIGITS = ['1', '2', '3', '4', '5'] as const;

/** Which view answers which key. package.json says the same (a test holds them together). */
export const SHORTCUTS: Readonly<Record<Surface, readonly ShortcutKey[]>> = {
  sidebar: ['N', ',', 'O', 'F', '-', '+', 'T', 'R', ...DIGITS],
  cockpit: [...DIGITS],
};
