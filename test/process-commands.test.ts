import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type { SessionProcess } from '../src/process/classify';
import { registerProcessCommands, type ProcessCommandDeps } from '../src/ui/process-commands';
import { clipboardWrites, registeredCommands } from './stubs/vscode';

const proc = (pid: number, ppid: number, command: string, label = command): SessionProcess => ({ pid, ppid, command, label, kind: 'work', elapsed: 10, rss: 1, cpu: 0, depth: ppid === 100 ? 0 : 1 });

// A shell a conversation started, and the server it left running.
const shell = proc(200, 100, "/bin/zsh -c source /Users/dev/.claude/shell-snapshots/snap.sh && eval 'pnpm dev' < /dev/null", 'pnpm dev');
const server = proc(201, 200, 'node vite', 'vite');
const ROW = { the: 'row' };

let log: string[];
let disposables: vscode.Disposable[];

function register(over: Partial<ProcessCommandDeps> = {}): void {
  disposables = registerProcessCommands({
    at: (node) => (node === ROW ? { proc: shell, among: [shell, server] } : undefined),
    kill: (targets) => {
      log.push(`kill ${targets.map((t) => t.pid).join(',')}`);
      return targets.length;
    },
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

beforeEach(() => {
  log = [];
  registeredCommands.length = 0;
  clipboardWrites.length = 0;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const d of disposables) d.dispose();
});

describe('the commands of a process row', () => {
  it('stop a process, and what it started, only once the question that names it is answered yes', async () => {
    register();
    const asked = vi.spyOn(vscode.window, 'showWarningMessage');
    // Closed without an answer: nothing dies.
    await run('kohVibe.killProcess', ROW);
    expect(asked).toHaveBeenCalledOnce();
    expect(String(asked.mock.calls[0]?.[0])).toContain('pnpm dev');
    expect(log).toEqual([]);

    asked.mockImplementation(async (...args: unknown[]) => args.at(-1) as never);
    const said = vi.spyOn(vscode.window, 'setStatusBarMessage');
    await run('kohVibe.killProcess', ROW);
    // The children first, then the process itself — and the list drawn again at once.
    expect(log).toEqual(['kill 201,200', 'render']);
    expect(said).toHaveBeenCalledWith('Koh-Vibe: 2 processes terminated', 3000);
  });

  it('copy the pid, and the command as one would type it again', async () => {
    register();
    await run('kohVibe.copyProcessPid', ROW);
    await run('kohVibe.copyProcessCommand', ROW);
    expect(clipboardWrites).toEqual(['200', 'pnpm dev']);
  });

  it('leave the clipboard alone, and say so, for a process with no command line', async () => {
    const bare = proc(300, 100, '');
    register({ at: () => ({ proc: bare, among: [bare] }) });
    const said = vi.spyOn(vscode.window, 'setStatusBarMessage');
    await run('kohVibe.copyProcessCommand', ROW);
    expect(clipboardWrites).toEqual([]);
    expect(said).toHaveBeenCalledWith('Koh-Vibe: this process has no command line', 3000);
  });

  it('do nothing for a row that is no process', async () => {
    register();
    const asked = vi.spyOn(vscode.window, 'showWarningMessage');
    for (const command of ['kohVibe.killProcess', 'kohVibe.copyProcessPid', 'kohVibe.copyProcessCommand']) await run(command, { another: 'row' });
    expect(asked).not.toHaveBeenCalled();
    expect(clipboardWrites).toEqual([]);
    expect(log).toEqual([]);
  });
});
