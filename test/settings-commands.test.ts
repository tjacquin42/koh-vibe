import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { settingsFile } from '../src/paths';
import { defaultSettings } from '../src/settings/model';
import { readSettings } from '../src/settings/store';
import { registerSettingsCommands, type SettingsCommandDeps } from '../src/ui/settings-commands';
import { quickPick, quickPicks, registeredCommands } from './stubs/vscode';

let home: string;
let log: string[];
let disposables: vscode.Disposable[];

function register(over: Partial<SettingsCommandDeps> = {}): void {
  disposables = registerSettingsCommands({
    settingsPath: settingsFile(home),
    settings: () => defaultSettings(),
    toggle: async (key, on) => {
      log.push(`${key} ${on ? 'on' : 'off'}`);
    },
    play: (volume) => log.push(`play ${volume}`),
    render: async () => {
      log.push('render');
    },
    ...over,
  });
}

const run = (command: string, ...args: unknown[]): unknown => {
  const found = registeredCommands.find((c) => c.command === command);
  if (found === undefined) throw new Error(`${command} was not registered`);
  return found.callback(...args);
};

/** The editor's `workbench.editor` settings, as the commands read and write them. */
function editorTabs(current: unknown, scopes: Record<string, unknown> = {}): Array<[string, unknown, vscode.ConfigurationTarget | undefined]> {
  const written: Array<[string, unknown, vscode.ConfigurationTarget | undefined]> = [];
  vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
    get: () => current,
    inspect: () => scopes,
    update: async (key: string, value: unknown, target?: vscode.ConfigurationTarget) => {
      written.push([key, value, target]);
    },
  } as unknown as vscode.WorkspaceConfiguration);
  return written;
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'koh-settings-'));
  log = [];
  registeredCommands.length = 0;
  quickPicks.length = 0;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const d of disposables) d.dispose();
  quickPick.choose = () => undefined;
  rmSync(home, { recursive: true, force: true });
});

describe('the settings commands', () => {
  it('flip the checkbox they are given, and nothing for a key that is not one', async () => {
    register();
    await run('kohVibe.toggleSetting', 'animate');
    await run('kohVibe.toggleSetting', 'volume');
    await run('kohVibe.toggleSetting', undefined);
    // Every toggle is on by default: flipped, it goes off.
    expect(log).toEqual(['animate off']);
  });

  describe('the editor tabs', () => {
    const pick = (label: string): void => {
      quickPick.choose = (items) => (items as Array<{ label: string }>).find((i) => i.label === label);
    };

    it('are written where the editor reads them: the user settings, unless a narrower scope already sets the value', async () => {
      register();
      const written = editorTabs('multiple');
      pick('one');
      await run('kohVibe.chooseTabs');
      expect(written).toEqual([['showTabs', 'single', vscode.ConfigurationTarget.Global]]);

      const inWorkspace = editorTabs('multiple', { workspaceValue: 'multiple' });
      await run('kohVibe.chooseTabs');
      expect(inWorkspace).toEqual([['showTabs', 'single', vscode.ConfigurationTarget.Workspace]]);
    });

    it('are left alone when the list is closed, or when the mode picked is the one in place', async () => {
      register();
      const written = editorTabs('single');
      await run('kohVibe.chooseTabs');
      pick('one');
      await run('kohVibe.chooseTabs');
      expect(written).toEqual([]);
    });
  });

  describe('the chime volume', () => {
    const opened = async (): Promise<(typeof quickPicks)[number]> => {
      await vi.waitFor(() => expect(quickPicks[0]?.shown).toBe(true));
      const pick = quickPicks[0];
      if (pick === undefined) throw new Error('no picker');
      return pick;
    };

    it('is heard at each level the arrow keys reach, and written once one is taken', async () => {
      register();
      const done = run('kohVibe.chooseVolume');
      const pick = await opened();
      expect(pick.items.map((i) => i.label)).toEqual(['0 %', '10 %', '20 %', '30 %', '40 %', '50 %', '60 %', '70 %', '80 %', '90 %', '100 %']);
      pick.highlight('30 %');
      pick.highlight('40 %');
      pick.accept('40 %');
      await done;

      expect((await readSettings(settingsFile(home))).volume).toBe(0.4);
      expect(log).toEqual(['play 0.3', 'play 0.4', 'render']);
    });

    it('is left as it was when the list is closed without choosing', async () => {
      register();
      const done = run('kohVibe.chooseVolume');
      const pick = await opened();
      pick.highlight('90 %');
      pick.escape();
      await done;

      expect((await readSettings(settingsFile(home))).volume).toBe(defaultSettings().volume);
      expect(log).toEqual(['play 0.9']);
    });
  });
});
