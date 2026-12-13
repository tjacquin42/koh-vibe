import type { Surface } from '../shared/protocol';
import { SHORTCUTS, type ShortcutKey } from '../shared/shortcuts';
import { isRecord } from '../shared/record';
import { COCKPIT_PANEL, SIDEBAR_VIEW } from './ids';

/** The command package.json's keybindings run, with `{ surface, key }` (shared/shortcuts.ts). */
export const SHORTCUT_COMMAND = 'kohVibeNext.shortcut';

/** The editor's name of a key: `cmd+n` on the Mac, `ctrl+n` elsewhere — `+` is the key of `=`. */
export function editorKey(key: ShortcutKey, mac: boolean): string {
  return `${mac ? 'cmd' : 'ctrl'}+${key === '+' ? '=' : key.toLowerCase()}`;
}

/**
 * When a view's keys are live. The cockpit is an editor tab: in front, and
 * the focus not in a side bar or the panel below — then it is in the cockpit.
 */
export function shortcutWhen(surface: Surface): string {
  return surface === 'sidebar' ? `focusedView == '${SIDEBAR_VIEW}'` : `activeWebviewPanelId == '${COCKPIT_PANEL}' && !sideBarFocus && !auxiliaryBarFocus && !panelFocus`;
}

/** The command's argument, as a keybinding passes it: a view, and a key that view answers. */
export function parseShortcut(raw: unknown): { surface: Surface; key: ShortcutKey } | undefined {
  if (!isRecord(raw)) return undefined;
  const { surface, key } = raw;
  if (surface !== 'sidebar' && surface !== 'cockpit') return undefined;
  const found = SHORTCUTS[surface].find((k) => k === key);
  return found === undefined ? undefined : { surface, key: found };
}
