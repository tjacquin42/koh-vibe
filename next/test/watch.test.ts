import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Watched {
  dir: string;
  fire: () => void;
  options: { recursive?: boolean; relevant?: (relative: string | null) => boolean; everyMs?: number };
  disposed: boolean;
}
const watched: Watched[] = [];
vi.mock('../../src/lib/folder-watch', () => ({
  watchFolder: (dir: string, fire: () => void, options: Watched['options']) => {
    const w: Watched = { dir, fire, options, disposed: false };
    watched.push(w);
    return { dispose: () => (w.disposed = true) };
  },
}));

const { isRelevant, watchHome } = await import('../src/host/watch');

beforeEach(() => {
  watched.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('watching the home', () => {
  const only = (): Watched => {
    const w = watched[0];
    if (w === undefined) throw new Error('nothing watched');
    return w;
  };

  it('listens to the whole home, to what isRelevant lets through, with a poll of five seconds', () => {
    watchHome('/home', () => undefined);
    expect(only()).toMatchObject({ dir: '/home', options: { recursive: true, relevant: isRelevant, everyMs: 5_000 } });
  });

  it('calls once, when a burst has gone quiet', () => {
    const changes: number[] = [];
    watchHome('/home', () => changes.push(Date.now()));
    for (let i = 0; i < 5; i++) {
      only().fire();
      vi.advanceTimersByTime(50);
    }
    expect(changes).toEqual([]);
    vi.advanceTimersByTime(120);
    expect(changes).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(changes).toHaveLength(1);
  });

  it('takes its quiet time and its poll from the options', () => {
    let calls = 0;
    watchHome('/home', () => calls++, { debounceMs: 10, pollMs: 777 });
    expect(only().options.everyMs).toBe(777);
    only().fire();
    vi.advanceTimersByTime(10);
    expect(calls).toBe(1);
  });

  it('calls nothing once disposed, not even for a change heard just before', () => {
    let calls = 0;
    const w = watchHome('/home', () => calls++);
    only().fire();
    w.dispose();
    vi.advanceTimersByTime(1_000);
    expect(calls).toBe(0);
    expect(only().disposed).toBe(true);
  });
});

describe('the home that is not there yet', () => {
  it('is no error, and is heard of by the poll alone', async () => {
    vi.useRealTimers();
    vi.resetModules();
    vi.doUnmock('../../src/lib/folder-watch');
    const { watchHome: real } = await import('../src/host/watch');
    const dir = await mkdtemp(join(tmpdir(), 'kvn-watch-'));
    await rm(dir, { recursive: true });
    let calls = 0;
    const w = real(dir, () => calls++, { debounceMs: 5, pollMs: 20 });
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 2_000, interval: 10 });
    w.dispose();
  });
});

describe('isRelevant', () => {
  it('ignores the spool, backups, the drain lock and temporary files', () => {
    expect(isRelevant('events/123.json')).toBe(false);
    expect(isRelevant('backups/x')).toBe(false);
    // Taken and given back at every drain: nothing a view shows.
    expect(isRelevant('locks/drain')).toBe(false);
    expect(isRelevant('sessions/.tmp-a-1-2')).toBe(false);
    expect(isRelevant('sessions/a.json')).toBe(true);
    expect(isRelevant('groups.json')).toBe(true);
    expect(isRelevant(null)).toBe(true);
  });
});
