import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_THEME } from '../src/shared/theme';
import { Preferences, type Memento } from '../src/host/preferences';

class FakeMemento implements Memento {
  readonly values = new Map<string, unknown>();
  get(key: string): unknown {
    return this.values.get(key);
  }
  update(key: string, value: unknown): Promise<void> {
    if (value === undefined) this.values.delete(key);
    else this.values.set(key, value);
    return Promise.resolve();
  }
}

let state: FakeMemento;
let editorSays: string;
let prefs: Preferences;
beforeEach(() => {
  state = new FakeMemento();
  editorSays = 'de';
  prefs = new Preferences(state, () => editorSays);
});

describe('the language', () => {
  it('follows the editor until one is picked, and the editor is asked at each use', () => {
    expect([prefs.languageChoice(), prefs.language()]).toEqual(['auto', 'de']);
    editorSays = 'fr';
    expect(prefs.language()).toBe('fr');
  });

  it('is the one picked, whatever the editor says', async () => {
    await prefs.setLanguage('en');
    expect([prefs.languageChoice(), prefs.language()]).toEqual(['en', 'en']);
  });

  it('falls back to « auto » for anything the editor kept that is not a choice', () => {
    state.values.set('kohVibeNext.language', 'klingon');
    expect(prefs.languageChoice()).toBe('auto');
  });
});

describe('the other settings', () => {
  it('asks before tidying unless the person said otherwise', async () => {
    expect(prefs.tidyAsk()).toBe(true);
    await prefs.setTidyAsk(false);
    expect(prefs.tidyAsk()).toBe(false);
    await prefs.setTidyAsk(true);
    expect(prefs.tidyAsk()).toBe(true);
  });

  it('has the default colours until some are kept, and gives back what was kept', async () => {
    expect(prefs.theme()).toEqual(DEFAULT_THEME);
    const mine = { current: { ...DEFAULT_THEME.current, hue: 90 }, slots: DEFAULT_THEME.slots };
    await prefs.setTheme(mine);
    expect(prefs.theme()).toEqual(mine);
  });

  it('shows the machine’s meters at the foot of the cockpit until that is turned off', async () => {
    expect(prefs.machineInCockpit()).toBe(true);
    await prefs.setMachineInCockpit(false);
    expect(prefs.machineInCockpit()).toBe(false);
    await prefs.setMachineInCockpit(true);
    expect(prefs.machineInCockpit()).toBe(true);
  });

  it('draws the machine’s meters as bars until rings are picked, and as bars again for anything else it finds kept', async () => {
    expect(prefs.machineLook()).toBe('bars');
    await prefs.setMachineLook('rings');
    expect(prefs.machineLook()).toBe('rings');
    await prefs.setMachineLook('dials' as unknown as 'bars');
    expect(prefs.machineLook()).toBe('bars');
  });

  it('keeps where artifacts open as the editor gives it back, unchecked: artifact-open.ts reads it as untrusted', async () => {
    await prefs.setArtifactOpen('editor');
    expect(prefs.artifactOpen()).toBe('editor');
  });
});

describe('the editor colours as they were before they were adapted', () => {
  it('is nothing until kept, then what was kept — « nothing at all » included', async () => {
    expect(prefs.ideBackup()).toBeUndefined();
    await prefs.setIdeBackup({ value: { 'editor.background': '#000000' } });
    expect(prefs.ideBackup()).toEqual({ value: { 'editor.background': '#000000' } });
    await prefs.setIdeBackup({ value: null });
    expect(prefs.ideBackup()).toEqual({ value: null });
    await prefs.setIdeBackup(undefined);
    expect(prefs.ideBackup()).toBeUndefined();
  });

  it('is nothing for a value that is not a backup', () => {
    state.values.set('kohVibeNext.ideColorsBackup', 'oops');
    expect(prefs.ideBackup()).toBeUndefined();
  });
});

describe('the tidying rules that used to live in the editor’s state', () => {
  let dir: string;
  let file: string;
  const lines: string[] = [];
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'kvn-prefs-'));
    file = join(dir, 'rules.md');
    lines.length = 0;
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('moves them to their file, once, and forgets them', async () => {
    state.values.set('kohVibeNext.tidyRules', ['Keep Veille together', 7]);
    await prefs.moveOldTidyRules(file, (l) => lines.push(l));
    expect(await readFile(file, 'utf8')).toContain('Keep Veille together');
    expect(state.values.has('kohVibeNext.tidyRules')).toBe(false);
    expect(lines).toEqual([]);
  });

  it('forgets an empty list without making a file', async () => {
    state.values.set('kohVibeNext.tidyRules', []);
    await prefs.moveOldTidyRules(file, (l) => lines.push(l));
    await expect(readFile(file, 'utf8')).rejects.toThrow();
    expect(state.values.has('kohVibeNext.tidyRules')).toBe(false);
  });

  it('does nothing when nothing was kept', async () => {
    await prefs.moveOldTidyRules(file, (l) => lines.push(l));
    await expect(readFile(file, 'utf8')).rejects.toThrow();
  });

  it('keeps them, and says why, when their file cannot be written', async () => {
    state.values.set('kohVibeNext.tidyRules', ['Keep Veille together']);
    // A file where a folder is needed.
    await writeFile(file, 'in the way');
    await prefs.moveOldTidyRules(join(file, 'inside', 'rules.md'), (l) => lines.push(l));
    expect(lines.some((l) => l.startsWith('tidy rules → not moved to'))).toBe(true);
    expect(state.values.has('kohVibeNext.tidyRules')).toBe(true);
  });
});
