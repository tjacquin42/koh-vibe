import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spoolDirs, type SpoolDirs } from '../src/paths';
import { ensureDirs } from '../src/spool/persist';
import { LOCK_STALE_MS, takeDrainLock } from '../src/spool/lock';

let home: string;
let dirs: SpoolDirs;

const NOW = 1_700_000_000_000;
const everyoneRuns = (): boolean => true;
const nobodyRuns = (): boolean => false;

/** A lock as another window would have left it. */
const lockOf = (pid: number, at: number): void => writeFileSync(join(dirs.locks, 'drain'), JSON.stringify({ pid, at }));

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'koh-lock-'));
  dirs = spoolDirs(home);
  await ensureDirs(dirs);
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe('the drain lock — one window drains the spool at a time', () => {
  it('goes to the first that asks, and to nobody else until it is given back', async () => {
    const first = await takeDrainLock(dirs, NOW, everyoneRuns);
    expect(first).toBeDefined();
    expect(await takeDrainLock(dirs, NOW + 1_000, everyoneRuns)).toBeUndefined();

    await first?.release();

    expect(await takeDrainLock(dirs, NOW + 2_000, everyoneRuns)).toBeDefined();
  });

  it('goes to one only, of several that ask at the same instant', async () => {
    const taken = await Promise.all(Array.from({ length: 8 }, () => takeDrainLock(dirs, NOW, everyoneRuns)));
    expect(taken.filter((lock) => lock !== undefined)).toHaveLength(1);
  });

  it('leaves nothing behind once given back, and never anything in the spool: a lock there would wake the watcher that had just drained', async () => {
    const lock = await takeDrainLock(dirs, NOW, everyoneRuns);
    expect(readdirSync(dirs.events)).toEqual(['rejected']);
    expect(readdirSync(dirs.locks)).toEqual(['drain']);
    await lock?.release();
    expect(readdirSync(dirs.locks)).toEqual([]);
  });

  it('is taken over at once from a window that no longer runs', async () => {
    lockOf(4242, NOW - 1_000);
    expect(await takeDrainLock(dirs, NOW, nobodyRuns)).toBeDefined();
  });

  it('is left to a window that runs, as long as its drain can still be one', async () => {
    lockOf(4242, NOW - LOCK_STALE_MS + 1_000);
    expect(await takeDrainLock(dirs, NOW, everyoneRuns)).toBeUndefined();
  });

  it('is taken over past that, whoever holds it: a drain that long is one nobody waits for any more', async () => {
    lockOf(4242, NOW - LOCK_STALE_MS - 1_000);
    expect(await takeDrainLock(dirs, NOW, everyoneRuns)).toBeDefined();
  });

  it('is taken over when it says nothing readable: nobody can be waited for', async () => {
    writeFileSync(join(dirs.locks, 'drain'), '{ cassé');
    expect(await takeDrainLock(dirs, NOW, everyoneRuns)).toBeDefined();
  });

  it('goes to one only, of several that find it abandoned at the same instant', async () => {
    // What really happens after a window dies while draining: the next event
    // wakes every other window at once, and each finds the same dead lock.
    lockOf(4242, NOW - 1_000);
    const taken = await Promise.all(Array.from({ length: 8 }, () => takeDrainLock(dirs, NOW, nobodyRuns)));
    expect(taken.filter((lock) => lock !== undefined)).toHaveLength(1);
  });

  it('does not give back a lock that is no longer its own', async () => {
    const mine = await takeDrainLock(dirs, NOW, everyoneRuns);
    // Taken over meanwhile — this window's drain went past the limit.
    const theirs = await takeDrainLock(dirs, NOW + LOCK_STALE_MS + 1_000, everyoneRuns);
    expect(theirs).toBeDefined();

    await mine?.release();

    expect(await takeDrainLock(dirs, NOW + LOCK_STALE_MS + 2_000, everyoneRuns)).toBeUndefined();
  });

  it('takes over at once from a drain of its own that this window gave up on', async () => {
    // The guard of a window stops waiting for a drain that does not come back
    // (lib/reentrant-guard.ts), and says so through the signal that drain
    // reads before it writes: from then on it writes nothing, and holds nothing.
    const signal = { abandoned: false };
    const stuck = await takeDrainLock(dirs, NOW, everyoneRuns, signal);
    expect(await takeDrainLock(dirs, NOW + 1_000, everyoneRuns)).toBeUndefined();

    signal.abandoned = true;
    const fresh = await takeDrainLock(dirs, NOW + 2_000, everyoneRuns);
    expect(fresh).toBeDefined();

    // And when the stuck one finally returns, it gives back nothing that is not its own.
    await stuck?.release();
    expect(await takeDrainLock(dirs, NOW + 3_000, everyoneRuns)).toBeUndefined();
  });

  it('takes again a lock this very window left behind: given back, but never deleted', async () => {
    // Its own process runs, and the lock is recent — yet nobody is draining.
    lockOf(process.pid, NOW - 1_000);
    expect(await takeDrainLock(dirs, NOW, everyoneRuns)).toBeDefined();
  });

  it('puts its folder back when it is gone: without a lock nothing drains, and the list would freeze until the window reloads', async () => {
    rmSync(dirs.locks, { recursive: true, force: true });
    const lock = await takeDrainLock(dirs, NOW, everyoneRuns);
    expect(lock).toBeDefined();
    expect(readdirSync(dirs.locks)).toEqual(['drain']);
  });

  it('is not taken where its folder cannot be made', async () => {
    rmSync(dirs.locks, { recursive: true, force: true });
    // A file where the folder should be.
    writeFileSync(dirs.locks, '');
    expect(await takeDrainLock(dirs, NOW, everyoneRuns)).toBeUndefined();
  });
});
