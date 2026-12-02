import { describe, expect, it } from 'vitest';
import { forEachLimit, mapLimit } from '../src/lib/pool';

/** A task that stays in flight until `release()` — so that what runs at once is driven, not timed. */
function gate(): { task: (item: number) => Promise<void>; started: number[]; inFlight: () => number; release: () => void } {
  const waiting: Array<() => void> = [];
  const started: number[] = [];
  let inFlight = 0;
  return {
    task: (item) => {
      started.push(item);
      inFlight += 1;
      return new Promise<void>((resolve) => {
        waiting.push(() => {
          inFlight -= 1;
          resolve();
        });
      });
    },
    started,
    inFlight: () => inFlight,
    release: () => waiting.shift()?.(),
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('forEachLimit', () => {
  it('runs every item, in order, never more than the limit at once', async () => {
    const g = gate();
    const done = forEachLimit([1, 2, 3, 4, 5], 2, g.task);
    await settle();
    expect(g.started).toEqual([1, 2]);
    expect(g.inFlight()).toBe(2);

    g.release();
    await settle();
    // One finished, one started: the place is taken at once, not at the end of a batch.
    expect(g.started).toEqual([1, 2, 3]);
    expect(g.inFlight()).toBe(2);

    for (let i = 0; i < 4; i += 1) {
      g.release();
      await settle();
    }
    await done;
    expect(g.started).toEqual([1, 2, 3, 4, 5]);
    expect(g.inFlight()).toBe(0);
  });

  it('takes any iterable, and nothing at all', async () => {
    const seen: string[] = [];
    await forEachLimit(new Map([['a', 1], ['b', 2]]).keys(), 4, async (key) => {
      seen.push(key);
    });
    expect(seen).toEqual(['a', 'b']);
    await expect(forEachLimit([], 4, async () => undefined)).resolves.toBeUndefined();
  });

  it('fails with the first task that fails, and starts nothing after it', async () => {
    const started: number[] = [];
    const run = forEachLimit([1, 2, 3, 4], 1, async (item) => {
      started.push(item);
      if (item === 2) throw new Error('boom');
    });
    await expect(run).rejects.toThrow('boom');
    expect(started).toEqual([1, 2]);
  });
});

describe('mapLimit', () => {
  it('gives back what each task returned, in the order of the items — not the order they finished in', async () => {
    const waits = [30, 0, 10];
    const out = await mapLimit(waits, 3, (ms) => new Promise<string>((resolve) => setTimeout(() => resolve(`after ${ms}`), ms)));
    expect(out).toEqual(['after 30', 'after 0', 'after 10']);
  });

  it('runs no more than the limit at once', async () => {
    let inFlight = 0;
    let most = 0;
    await mapLimit([1, 2, 3, 4, 5, 6], 2, async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await settle();
      inFlight -= 1;
    });
    expect(most).toBe(2);
  });
});
