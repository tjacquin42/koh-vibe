import { describe, expect, it } from 'vitest';
import type { LiveSession } from '../src/claude/registry';
import type { AgentCall } from '../src/events/types';
import type { Orphan } from '../src/process/orphans';
import { parsePs, tableOf, type ProcTable } from '../src/process/scan';
import { ProcessWatch, type ProcessReaders } from '../src/process/watch';

const SHELL = "/bin/zsh -c source /Users/dev/.claude/shell-snapshots/snap.sh && eval 'pnpm dev' < /dev/null";
// Conversation « a » (pid 100) runs a shell and the server it started; pid 900 belongs to nobody.
const TABLE = tableOf(parsePs(['100   1  10 1000 0.0 /path/to/claude', `200 100  10 1000 0.0 ${SHELL}`, '201 200  10 1000 0.0 node vite', '900   1  10 1000 0.0 node server.js', '901 900  10 1000 0.0 node worker.js'].join('\n')));
const LIVE = new Map<string, LiveSession>([['a', { pid: 100, sessionId: 'a', cwd: '/work/a', entrypoint: 'cli' }]]);

function watching(over: Partial<ProcessReaders> = {}) {
  const asked: string[] = [];
  const watch = new ProcessWatch({
    table: async (): Promise<ProcTable> => {
      asked.push('ps');
      return TABLE;
    },
    live: async () => LIVE,
    orphans: async (_table, roots): Promise<Orphan[]> => {
      asked.push(`lsof under ${roots.join(',')}`);
      return [];
    },
    ...over,
  });
  return { watch, asked };
}

const noCalls = (): AgentCall[] | undefined => undefined;
const pids = (procs: ReadonlyMap<string, ReadonlyArray<{ pid: number }>>): Record<string, number[]> => Object.fromEntries([...procs].map(([id, list]) => [id, list.map((p) => p.pid)]));

describe('ProcessWatch — what the conversations run, as last looked at', () => {
  it('asks the system nothing while no view shows the processes, and forgets what it knew', async () => {
    // A `ps` of the machine costs some 40 ms, at every render: not for a list nobody can see.
    const { watch, asked } = watching();
    await watch.scan('sessions', { roots: [], callsOf: noCalls, now: 0 });
    expect(watch.ofSession('a', 200)).toBeDefined();
    asked.length = 0;

    expect(await watch.scan('none', { roots: [], callsOf: noCalls, now: 0 })).toEqual(new Map());
    expect(asked).toEqual([]);
    expect(watch.ofSession('a', 200)).toBeUndefined();
  });

  it('lists what each running conversation started, and marks what a subagent ran', async () => {
    const { watch, asked } = watching();
    const callsOf = (id: string): AgentCall[] | undefined => (id === 'a' ? [{ target: 'pnpm dev', id: 'a1', type: 'Explore', at: 0 }] : undefined);
    const found = await watch.scan('sessions', { roots: ['/work/a'], callsOf, now: 1_000 });
    expect(pids(found)).toEqual({ a: [200, 201] });
    expect(found.get('a')?.map((p) => p.agent?.type)).toEqual(['Explore', 'Explore']);
    // The orphan hunt is a second reading, for the Processes view alone.
    expect(asked).toEqual(['ps']);
    expect(watch.orphans).toEqual([]);
  });

  it('looks for what no conversation carries only for the Processes view, under the folders it is given', async () => {
    const lost = { root: TABLE.byPid.get(900), tree: [], cwd: '/work/a/api' } as unknown as Orphan;
    const { watch, asked } = watching({
      orphans: async (_table, roots) => {
        asked.push(`lsof under ${roots.join(',')}`);
        return [lost];
      },
    });
    await watch.scan('all', { roots: ['/work/a', '/work/b'], callsOf: noCalls, now: 0 });
    expect(asked).toEqual(['ps', 'lsof under /work/a,/work/b']);
    expect(watch.orphans).toEqual([lost]);
  });

  it('finds again the process of a row, with the list it sits in — and nothing for one that has left', async () => {
    const { watch } = watching();
    await watch.scan('sessions', { roots: [], callsOf: noCalls, now: 0 });
    const found = watch.ofSession('a', 201);
    expect(found?.proc.pid).toBe(201);
    expect(found?.among.map((p) => p.pid)).toEqual([200, 201]);
    expect(watch.ofSession('a', 999)).toBeUndefined();
    expect(watch.ofSession('nobody', 201)).toBeUndefined();
  });

  it('finds an orphan with everything under it, from the table itself: no conversation lists it', async () => {
    const { watch } = watching();
    await watch.scan('all', { roots: ['/work/a'], callsOf: noCalls, now: 0 });
    const found = watch.ofOrphan(900);
    expect(found?.proc.pid).toBe(900);
    expect(found?.among.map((p) => p.pid)).toEqual([900, 901]);
    expect(watch.ofOrphan(12_345)).toBeUndefined();
  });
});
