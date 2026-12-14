import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isHostMessage } from '../src/shared/protocol';
import { SHORTCUT_COMMAND, editorKey, parseShortcut, shortcutWhen } from '../src/host/shortcuts';
import { SHORTCUTS } from '../src/shared/shortcuts';

interface Binding {
  command: string;
  key: string;
  mac?: string;
  when?: string;
  args?: { surface?: string; key?: string };
}

const manifest = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as { contributes: { keybindings?: Binding[] } };
const bindings = (manifest.contributes.keybindings ?? []).filter((b) => b.command === SHORTCUT_COMMAND);

describe('the shortcuts the editor binds (13/12)', () => {
  it('says the editor’s name of each key: Cmd on the Mac, Ctrl elsewhere — and = for +', () => {
    expect(editorKey('N', true)).toBe('cmd+n');
    expect(editorKey('N', false)).toBe('ctrl+n');
    expect(editorKey(',', true)).toBe('cmd+,');
    expect(editorKey('+', true)).toBe('cmd+=');
    expect(editorKey('3', false)).toBe('ctrl+3');
  });

  it('binds every key of every view in package.json, once, live only while that view has the focus', () => {
    const expected = Object.entries(SHORTCUTS).flatMap(([surface, keys]) =>
      keys.map((key) => ({ command: SHORTCUT_COMMAND, key: editorKey(key, false), mac: editorKey(key, true), when: shortcutWhen(surface as keyof typeof SHORTCUTS), args: { surface, key } })),
    );
    expect(bindings).toEqual(expected);
  });

  it('keeps the sidebar’s keys to the sidebar and the cockpit’s to the cockpit', () => {
    // 14/12: the editor never marks the sidebar focused when the click lands in its page — the page says it itself.
    expect(shortcutWhen('sidebar')).toBe("kohVibeNext.sidebarFocused || focusedView == 'kohVibeNext.sidebar'");
    expect(shortcutWhen('cockpit')).toContain("activeWebviewPanelId == 'kohVibeNext.cockpit'");
    expect(shortcutWhen('cockpit')).toContain('!sideBarFocus');
  });

  it('takes the command’s argument only for a key its view answers', () => {
    expect(parseShortcut({ surface: 'sidebar', key: 'N' })).toEqual({ surface: 'sidebar', key: 'N' });
    expect(parseShortcut({ surface: 'cockpit', key: '2' })).toEqual({ surface: 'cockpit', key: '2' });
    expect(parseShortcut({ surface: 'cockpit', key: 'N' })).toBeUndefined();
    expect(parseShortcut({ surface: 'elsewhere', key: 'N' })).toBeUndefined();
    expect(parseShortcut('N')).toBeUndefined();
  });

  it('lets a shortcut through to the view by a key it binds, and nothing else', () => {
    expect(isHostMessage({ type: 'shortcut', key: 'N' })).toBe(true);
    expect(isHostMessage({ type: 'shortcut', key: '1' })).toBe(true);
    expect(isHostMessage({ type: 'shortcut', key: 'X' })).toBe(false);
    expect(isHostMessage({ type: 'shortcut' })).toBe(false);
  });
});
