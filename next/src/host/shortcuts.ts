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
 * Set while the sidebar's page has the focus, as the page says it (14/12):
 * the editor never makes the sidebar its `focusedView` when the click lands
 * in the page, so that key alone left every Cmd key to what had the focus before.
 */
export const SIDEBAR_FOCUS_KEY = 'kohVibeNext.sidebarFocused';

/**
 * When a view's keys are live. The sidebar: while its page has the focus — or
 * the editor says so, as it does when the focus came by the keyboard. The
 * cockpit is an editor tab: in front, and the focus not in a side bar or the
 * panel below — then it is in the cockpit.
 */
export function shortcutWhen(surface: Surface): string {
  return surface === 'sidebar' ? `${SIDEBAR_FOCUS_KEY} || focusedView == '${SIDEBAR_VIEW}'` : `activeWebviewPanelId == '${COCKPIT_PANEL}' && !sideBarFocus && !auxiliaryBarFocus && !panelFocus`;
}

/** The command's argument, as a keybinding passes it: a view, and a key that view answers. */
export function parseShortcut(raw: unknown): { surface: Surface; key: ShortcutKey } | undefined {
  if (!isRecord(raw)) return undefined;
  const { surface, key } = raw;
  if (surface !== 'sidebar' && surface !== 'cockpit') return undefined;
  const found = SHORTCUTS[surface].find((k) => k === key);
  return found === undefined ? undefined : { surface, key: found };
}
