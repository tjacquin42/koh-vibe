import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { folderRow } from '../src/commands';
import { readGroups } from '../src/groups/store';
import { folderRulesFile, groupsFile } from '../src/paths';
import { registerFolderCommands, type FolderCommandDeps } from '../src/ui/folder-commands';
import { quickPicks, registeredCommands } from './stubs/vscode';

let home: string;
let log: string[];
let disposables: vscode.Disposable[];

/** A folder's row as the new views hand it over (src/commands.ts). */
const folder = folderRow;

/** The folders file as two folders, « g1 » blue and holding a conversation. */
function twoFolders(): void {
  writeFileSync(
    groupsFile(home),
    JSON.stringify({
      version: 1,
      groups: [
        { id: 'g1', name: 'VIDEO', order: 0, color: 'blue' },
        { id: 'g2', name: 'PRO', order: 1 },
      ],
      assignments: { s1: 'g1' },
      sessionOrder: {},
      artifacts: {},
    }),
  );
}

function register(over: Partial<FolderCommandDeps> = {}): void {
  let n = 0;
  disposables = registerFolderCommands({
    groupsPath: groupsFile(home),
    home,
    render: async () => {
      log.push('render');
    },
    newSession: async (groupId, prompt) => {
      log.push(`new session in ${groupId}: ${prompt.split('\n')[0]}`);
    },
    preview: { set: (id, color) => log.push(`preview ${id} ${color ?? 'none'}`), clear: () => log.push('preview off') },
    newId: () => `new-${(n += 1)}`,
    ...over,
  });
}

const run = (command: string, ...args: unknown[]): unknown => {
  const found = registeredCommands.find((c) => c.command === command);
  if (found === undefined) throw new Error(`${command} was not registered`);
  return found.callback(...args);
};

const names = async (): Promise<string[]> => (await readGroups(groupsFile(home))).groups.map((g) => g.name);

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'koh-folders-'));
  log = [];
  registeredCommands.length = 0;
  quickPicks.length = 0;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const d of disposables) d.dispose();
  rmSync(home, { recursive: true, force: true });
});

describe('the folder commands', () => {
  it('make a folder from the name typed, and draw the list again', async () => {
    register();
    vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Perso');
    await run('kohVibe.newGroup');
    expect(await names()).toEqual(['Perso']);
    expect(log).toEqual(['render']);
  });

  it('write nothing when the name box is closed, and say why when the name is empty', async () => {
    register();
    const said = vi.spyOn(vscode.window, 'showErrorMessage');
    await run('kohVibe.newGroup');
    expect(existsSync(groupsFile(home))).toBe(false);
    expect(said).not.toHaveBeenCalled();

    vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('   ');
    await run('kohVibe.newGroup');
    expect(said).toHaveBeenCalledOnce();
    expect(existsSync(groupsFile(home))).toBe(false);
  });

  it('rename and delete the folder of the row they were chosen on — and ask nothing without a row', async () => {
    twoFolders();
    register();
    const asked = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('FILMS');
    await run('kohVibe.renameGroup', undefined);
    expect(asked).not.toHaveBeenCalled();

    await run('kohVibe.renameGroup', folder('g1'));
    expect(await names()).toEqual(['FILMS', 'PRO']);

    await run('kohVibe.deleteGroup', folder('g2'));
    expect(await names()).toEqual(['FILMS']);
    // Its conversations go back to « no folder », they are not lost with it.
    await run('kohVibe.deleteGroup', folder('g1'));
    expect((await readGroups(groupsFile(home))).assignments).toEqual({});
  });

  describe('the colour picker', () => {
    const colorOf = async (id: string): Promise<string | undefined> => (await readGroups(groupsFile(home))).groups.find((g) => g.id === id)?.color;
    const opened = async (): Promise<(typeof quickPicks)[number]> => {
      await vi.waitFor(() => expect(quickPicks[0]?.shown).toBe(true));
      const pick = quickPicks[0];
      if (pick === undefined) throw new Error('no picker');
      return pick;
    };

    it('opens on the colour the folder has, shows each colour on the folder as the cursor moves, and writes the one taken', async () => {
      twoFolders();
      register();
      const done = run('kohVibe.colorGroup', folder('g1'));
      const pick = await opened();
      expect(pick.activeItems.map((i) => i.label)).toEqual(['Blue']);

      pick.highlight('Red');
      pick.accept('Red');
      await done;

      expect(await colorOf('g1')).toBe('red');
      expect(log).toEqual(['preview g1 red', 'preview off', 'render']);
    });

    it('writes nothing when the list is closed without choosing, and the folder goes back to what it holds', async () => {
      twoFolders();
      register();
      const done = run('kohVibe.colorGroup', folder('g1'));
      const pick = await opened();
      pick.highlight('Green');
      pick.escape();
      await done;

      expect(await colorOf('g1')).toBe('blue');
      expect(log).toEqual(['preview g1 green', 'preview off']);
    });

    it('takes « None » for a choice: the colour goes', async () => {
      twoFolders();
      register();
      const done = run('kohVibe.colorGroup', folder('g1'));
      const pick = await opened();
      pick.accept('None');
      await done;

      expect(await colorOf('g1')).toBeUndefined();
    });
  });

  it('open a conversation filed in the folder to add a rule to it, its name in the prompt', async () => {
    twoFolders();
    register();
    await run('kohVibe.addFolderRule', folder('g1'));
    await run('kohVibe.addFolderRule', folder('gone'));
    await run('kohVibe.addFolderRule', undefined);
    expect(log).toEqual(['new session in g1: Folder rule — VIDEO']);
  });

  it('open a folder’s rules, written with its name the first time', async () => {
    twoFolders();
    register();
    const shown = vi.spyOn(vscode.window, 'showTextDocument');
    await run('kohVibe.openFolderRules', folder('g1'));
    expect(existsSync(folderRulesFile(home, 'g1'))).toBe(true);
    expect(shown).toHaveBeenCalledOnce();

    await run('kohVibe.openFolderRules', folder('gone'));
    expect(shown).toHaveBeenCalledOnce();
  });
});
