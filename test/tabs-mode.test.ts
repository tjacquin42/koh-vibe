import { describe, expect, it } from 'vitest';
import { parseTabsMode, TABS_MODES, tabsTarget } from '../src/settings/tabs';

describe('parseTabsMode — what the editor holds in workbench.editor.showTabs', () => {
  it('takes the three values the editor knows', () => {
    for (const mode of TABS_MODES) expect(parseTabsMode(mode)).toBe(mode);
  });

  it('reads the boolean of editors older than VSCode 1.81: false was one tab as a title', () => {
    expect(parseTabsMode(true)).toBe('multiple');
    expect(parseTabsMode(false)).toBe('single');
  });

  it('falls back to the editor default on anything else', () => {
    expect(parseTabsMode(undefined)).toBe('multiple');
    expect(parseTabsMode('both')).toBe('multiple');
  });
});

describe('tabsTarget — where a change takes effect', () => {
  it('writes to the user settings unless a narrower scope already sets the value', () => {
    // Written to the user settings while the workspace holds its own value,
    // the change would be saved and never seen.
    expect(tabsTarget({})).toBe('global');
    expect(tabsTarget({ globalValue: 'single' })).toBe('global');
    expect(tabsTarget({ workspaceValue: 'none' })).toBe('workspace');
    expect(tabsTarget({ workspaceValue: 'none', workspaceFolderValue: 'single' })).toBe('workspaceFolder');
  });
});
