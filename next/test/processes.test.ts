import { describe, expect, it } from 'vitest';
import { locateProcess, scanProcesses, type ProcessDeps } from '../src/host/processes';
import { tableOf, type ProcRow } from '../../src/process/scan';
import type { LiveSession } from '../../src/claude/registry';

const row = (pid: number, ppid: number, command: string): ProcRow => ({ pid, ppid, elapsed: 30, rss: 1024, command });

const rows = [
  row(10, 1, 'claude'),
  row(11, 10, 'node mcp.js'),
  // A tool shell as Claude Code really starts one: the command sits in the `eval`.
  row(12, 10, "/bin/zsh -c source /home/me/.claude/shell-snapshots/x.sh 2>/dev/null || true && eval 'pnpm dev' < /dev/null && pwd -P >| /tmp/claude-1-cwd"),
  row(13, 12, 'vite'),
  row(20, 1, 'claude'),
  row(30, 1, 'node server.js'),
];

function deps(agents?: ProcessDeps['agents']): ProcessDeps {
  const live = new Map<string, LiveSession>([
    ['a', { pid: 10, sessionId: 'a', cwd: '/w/a', entrypoint: 'cli' }],
    ['b', { pid: 20, sessionId: 'b', cwd: '/w/b', entrypoint: 'cli' }],
  ]);
  return { table: async () => tableOf(rows), live: async () => live, ...(agents === undefined ? {} : { agents }) };
}

describe('scanProcesses', () => {
  it('lists each live conversation’s processes by kind, and leaves out the ones running nothing', async () => {
    const v = await scanProcesses(deps(), 5);
    expect(v.at).toBe(5);
    expect(Object.keys(v.bySession)).toEqual(['a']);
    expect(v.bySession['a']?.map((p) => [p.pid, p.kind, p.depth])).toEqual([
      [11, 'mcp', 0],
      [12, 'shell', 0],
      [13, 'work', 1],
    ]);
  });
});

describe('scanProcesses — what a subagent started', () => {
  it('marks the command a subagent ran with the agent’s kind, and everything under it', async () => {
    // The engine knows it from the hooks (V1 process/agents.ts): the tool shell
    // that ran « pnpm dev », hence the server it started.
    const agents = { markOf: (command: string) => (command === 'pnpm dev' ? { id: 'a1', type: 'general-purpose' } : undefined) };
    const v = await scanProcesses(deps(() => agents), 5);
    expect(v.bySession['a']?.map((p) => [p.pid, p.agent])).toEqual([
      [11, undefined],
      [12, 'general-purpose'],
      [13, 'general-purpose'],
    ]);
  });

  it('marks nothing while the engine has not started, or when no subagent ran anything', async () => {
    const none = { markOf: () => undefined };
    for (const d of [deps(), deps(() => undefined), deps(() => none)]) {
      expect((await scanProcesses(d, 5)).bySession['a']?.every((p) => p.agent === undefined)).toBe(true);
    }
  });
});

describe('locateProcess', () => {
  it('finds a listed process again, with the list it sits in', async () => {
    const found = await locateProcess(deps(), 13);
    expect(found?.proc.pid).toBe(13);
    expect(found?.among.map((p) => p.pid)).toEqual([11, 12, 13]);
  });

  it('finds nothing for a pid no conversation runs — a server left behind, a conversation itself', async () => {
    expect(await locateProcess(deps(), 30)).toBeUndefined();
    expect(await locateProcess(deps(), 10)).toBeUndefined();
    expect(await locateProcess(deps(), 999)).toBeUndefined();
  });
});
