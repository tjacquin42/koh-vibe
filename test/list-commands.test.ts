import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type { ClosedEntry } from '../src/closed/model';
import { ENGINE_COMMANDS, folderRow } from '../src/commands';
import type { Session } from '../src/events/types';
import { registerListCommands, type ListCommandDeps } from '../src/ui/list-commands';
import type { SearchItem } from '../src/ui/search';
import { openedUrls, quickPick, registeredCommands } from './stubs/vscode';

const session: Session = { id: 's1', cwd: '/w', project: 'w', origin: 'vscode', status: 'idle', toolCount: 0, lastEventAt: 0 };
const closed: ClosedEntry = { id: 'c1', cwd: '/w', project: 'w', origin: 'vscode', closedAt: 5 };
const RESULTS: SearchItem[] = [
  { label: 'a conversation', target: { kind: 'session', session } },
  { label: 'a page', target: { kind: 'artifact', slug: 'a1' } },
  { label: 'a closed one', target: { kind: 'closed', entry: closed } },
];

let log: string[];
let disposables: vscode.Disposable[];

function register(over: Partial<ListCommandDeps> = {}): void {
  disposables = registerListCommands({
    installScript: '/ext/out/install-hooks.cjs',
    refresh: async () => {
      log.push('refresh');
      return [];
    },
    newSession: async (groupId) => void log.push(`new:${groupId ?? 'nowhere'}`),
    results: () => RESULTS,
    showRow: async (target) => void log.push(`show:${target.kind}`),
    bringBack: async (entry) => void log.push(`bringBack:${entry.id}`),
    unfileArtifact: async (slug) => void log.push(`unfile:${slug}`),
    refreshUsage: async () => {
      log.push('usage');
      return true;
    },
    ...over,
  });
}

const run = (command: string, ...args: unknown[]): unknown => {
  const found = registeredCommands.find((c) => c.command === command);
  if (found === undefined) throw new Error(`${command} was not registered`);
  return found.callback(...args);
};

beforeEach(() => {
  log = [];
  registeredCommands.length = 0;
  openedUrls.length = 0;
  quickPick.choose = () => undefined;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const d of disposables) d.dispose();
});

describe('the commands of the list as a whole', () => {
  it('say how many conversations a refresh found again, and nothing when it found none', async () => {
    const said = vi.spyOn(vscode.window, 'showInformationMessage');
    register();
    await run('kohVibe.refresh');
    expect(said).not.toHaveBeenCalled();
    for (const d of disposables) d.dispose();
    registeredCommands.length = 0;
    let found = ['a'];
    register({ refresh: async () => found });
    await run('kohVibe.refresh');
    found = ['a', 'b', 'c'];
    await run('kohVibe.refresh');
    expect(said.mock.calls.map((c) => c[0])).toEqual(['Koh-Vibe: one conversation found again', 'Koh-Vibe: 3 conversations found again']);
  });

  it('open a new conversation, in the folder of the row it was asked from', async () => {
    register();
    await run(ENGINE_COMMANDS.newSession);
    await run(ENGINE_COMMANDS.newSessionInFolder, folderRow('g1'));
    expect(log).toEqual(['new:nowhere', 'new:g1']);
  });

  it('run the installer shipped with the package in a terminal, to install and to uninstall', async () => {
    const sent: string[] = [];
    vi.spyOn(vscode.window, 'createTerminal').mockImplementation(() => ({ sendText: (text: string) => void sent.push(text), show: () => undefined }) as never);
    register();
    await run(ENGINE_COMMANDS.installHooks);
    await run('kohVibe.uninstallHooks');
    // Quoted: the package may sit under a path with a space in it.
    expect(sent).toEqual(['node "/ext/out/install-hooks.cjs"', 'node "/ext/out/install-hooks.cjs" --uninstall']);
  });

  it('take a page out of its folder, from its row there', async () => {
    register();
    await run('kohVibe.unfileFolderArtifact', { kind: 'artifact', groupId: 'g1', artifact: { slug: 'a1' } });
    await run('kohVibe.unfileFolderArtifact', folderRow('g1'));
    expect(log).toEqual(['unfile:a1']);
  });

  it('say the usage is unavailable when it could not be read, and nothing when it was', async () => {
    const said = vi.spyOn(vscode.window, 'showInformationMessage');
    register();
    await run('kohVibe.refreshUsage');
    expect(said).not.toHaveBeenCalled();
    for (const d of disposables) d.dispose();
    registeredCommands.length = 0;
    register({ refreshUsage: async () => false });
    await run('kohVibe.refreshUsage');
    expect(String(said.mock.calls[0]?.[0])).toContain('usage unavailable');
  });
});

describe('the search', () => {
  it('shows the row of a conversation, then opens it as a click would', async () => {
    register();
    const ran = vi.spyOn(vscode.commands, 'executeCommand');
    quickPick.choose = (items) => items[0];
    await run('kohVibe.searchSessions');
    expect(log).toEqual(['show:session']);
    expect(ran).toHaveBeenCalledWith('kohVibe.focusSession', session);
  });

  it('shows the row of a page, then opens the page', async () => {
    register();
    quickPick.choose = (items) => items[1];
    await run('kohVibe.searchSessions');
    expect(log).toEqual(['show:artifact']);
    expect(openedUrls).toEqual(['https://claude.ai/artifact/a1']);
  });

  it('brings a closed conversation back: it has no row to show', async () => {
    register();
    quickPick.choose = (items) => items[2];
    await run('kohVibe.searchSessions');
    expect(log).toEqual(['bringBack:c1']);
  });

  it('does nothing when the list is closed without a choice', async () => {
    register();
    await run('kohVibe.searchSessions');
    expect(log).toEqual([]);
  });
});
