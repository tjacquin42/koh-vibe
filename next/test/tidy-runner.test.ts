import { describe, expect, it } from 'vitest';
import type { ArtifactView } from '../src/shared/protocol';
import { tidyRunner, type Move, type TidyRunDeps } from '../src/host/tidy';

const PAGES: ArtifactView[] = [
  { slug: 'plan', title: 'Plan', pinned: false },
  { slug: 'notes', title: 'Notes', pinned: false, project: 'koh' },
];

/** The run's collaborators, recording what was asked of them in order. */
function harness(over: Partial<TidyRunDeps> = {}) {
  const calls: string[] = [];
  const applied: Move[][] = [];
  const deps: TidyRunDeps = {
    refreshArtifacts: async () => void calls.push('refresh'),
    artifacts: async () => PAGES,
    rules: async () => ['Keep Veille together'],
    ask: async (prompt) => {
      calls.push('ask');
      expect(prompt).toContain('Keep Veille together');
      expect(prompt).toContain('"slug":"plan"');
      return JSON.stringify({ moves: [{ slug: 'plan', project: 'koh' }, { slug: 'ghost', project: 'koh' }] });
    },
    apply: async (moves) => void applied.push([...moves]),
    changed: () => void calls.push('changed'),
    ...over,
  };
  return { calls, applied, run: tidyRunner(deps) };
}

describe('the tidying run', () => {
  it('refreshes the list, asks the agent, writes the moves that are checked, and says how many', async () => {
    const { calls, applied, run } = harness();
    expect(await run()).toEqual({ ok: true, count: 1 });
    expect(calls).toEqual(['refresh', 'ask', 'changed']);
    // « ghost » is no page of the list: dropped.
    expect(applied).toEqual([[{ slug: 'plan', project: 'koh' }]]);
  });

  it('asks nothing of the agent when there is no artifact', async () => {
    const { calls, run } = harness({ artifacts: async () => [] });
    expect(await run()).toEqual({ ok: true, count: 0 });
    expect(calls).toEqual(['refresh']);
  });

  it('fails, writing nothing, when the agent gave no answer', async () => {
    const { applied, calls, run } = harness({ ask: async () => undefined });
    expect(await run()).toEqual({ ok: false, error: 'failed' });
    expect(applied).toEqual([]);
    expect(calls).not.toContain('changed');
  });

  it('runs one at a time: an ask while one runs does nothing, and the next one after it runs again', async () => {
    let finish: (answer: string) => void = () => undefined;
    const { calls, run } = harness({ ask: () => new Promise<string>((resolve) => (finish = resolve)) });
    const first = run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await run()).toEqual({ ok: true, count: 0 });
    finish('{"moves":[]}');
    expect(await first).toEqual({ ok: true, count: 0 });
    expect(calls.filter((c) => c === 'refresh')).toHaveLength(1);
    const again = run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish('{"moves":[]}');
    await again;
    expect(calls.filter((c) => c === 'refresh')).toHaveLength(2);
  });

  it('can run again after a failure', async () => {
    let fail = true;
    const { run } = harness({
      refreshArtifacts: async () => {
        if (fail) throw new Error('offline');
      },
    });
    await expect(run()).rejects.toThrow('offline');
    fail = false;
    expect(await run()).toEqual({ ok: true, count: 1 });
  });
});
