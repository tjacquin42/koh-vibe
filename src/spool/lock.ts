import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { processAlive } from '../claude/registry';
import { isErrnoException } from '../lib/errno';
import { isRecord } from '../lib/json';
import { GUARD_TIMEOUT_MS, type AbandonSignal } from '../lib/reentrant-guard';
import type { SpoolDirs } from '../paths';

/**
 * One window drains the spool at a time.
 *
 * Every window of every editor watches the same spool, and each used to
 * drain it on its own: read an event, read the session it speaks of, reduce,
 * write the session, delete the event. Two windows a moment apart on the same
 * events then wrote over each other — one counted a tool the other had
 * already counted, or wrote back a state older than the one just written,
 * and with it lost a « waiting », a « done », an end. Measured on four
 * windows and a burst of three hundred tool calls: one in ten counted twice.
 *
 * So the drain is a turn to take: a file, created only if it is not there,
 * that says which process drains and since when. The others leave the spool
 * alone and read the state the drainer writes.
 *
 * A window can die holding it. The lock is then taken over — at once when its
 * process no longer runs, and past `LOCK_STALE_MS` whoever holds it.
 */

/**
 * Past this, a lock is one nobody waits for any more: the window that took
 * it gives up on its own drain after `GUARD_TIMEOUT_MS`.
 */
export const LOCK_STALE_MS = 2 * GUARD_TIMEOUT_MS;

export interface DrainLock {
  /** Gives the lock back — unless it was taken over meanwhile, and is no longer ours to give. */
  release(): Promise<void>;
}

let seq = 0;

/**
 * The locks this process holds, by file: what each says, and the signal of
 * the drain that took it. What a window knows of itself needs no reading: it
 * is not asked to wait for its own drain, and a lock it left behind — given
 * back, but never deleted — is not taken for one somebody holds.
 */
const ours = new Map<string, { mine: string; signal: AbandonSignal | undefined }>();

function lockFile(dirs: SpoolDirs): string {
  return join(dirs.locks, 'drain');
}

/** Who holds a lock and since when, or nothing for one that does not say. */
function holderOf(raw: string): { pid: number; at: number } | undefined {
  let holder: unknown;
  try {
    holder = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(holder)) return undefined;
  const { pid, at } = holder;
  return typeof pid === 'number' && typeof at === 'number' ? { pid, at } : undefined;
}

/**
 * Whether what a lock says still holds: another process, that runs, since
 * not too long. One of this process's own is never waited for — this window
 * is not draining, or it would not be asking.
 */
function held(raw: string, now: number, alive: (pid: number) => boolean): boolean {
  const holder = holderOf(raw);
  return holder !== undefined && holder.pid !== process.pid && alive(holder.pid) && now - holder.at <= LOCK_STALE_MS;
}

/**
 * Puts our lock in place if there is none. Written whole beside its place,
 * then linked there: a link refuses to replace, and what another window
 * reads is never half a lock.
 *
 * Its folder is put back when it is gone — deleted by hand while the
 * extension runs: with no lock to take nothing would drain, and the list
 * would stand still until the window reloads.
 */
async function place(lock: string, mine: string): Promise<boolean> {
  const staged = `${lock}.${process.pid}.${(seq += 1)}`;
  try {
    await writeFile(staged, mine, 'utf8').catch(async (err: unknown) => {
      if (!isErrnoException(err) || err.code !== 'ENOENT') throw err;
      await mkdir(dirname(lock), { recursive: true });
      await writeFile(staged, mine, 'utf8');
    });
    await link(staged, lock);
    return true;
  } catch {
    // Somebody holds it — or there is nowhere to put one.
    return false;
  } finally {
    await unlink(staged).catch(() => undefined);
  }
}

/**
 * Takes an abandoned lock out of the way.
 *
 * Moved aside under a name of our own rather than deleted: every window
 * finds the same dead lock at the same instant — the next event wakes them
 * all — and one that deleted « the » lock a moment late would delete the
 * fresh one the first has just placed. What was moved is read again; if it
 * is not the lock we judged, it goes back.
 */
async function clear(lock: string, abandoned: string): Promise<void> {
  const aside = `${lock}.${process.pid}.${(seq += 1)}`;
  try {
    await rename(lock, aside);
  } catch {
    return; // another window was faster
  }
  const moved = await readFile(aside, 'utf8').catch(() => undefined);
  if (moved !== abandoned) await link(aside, lock).catch(() => undefined);
  await unlink(aside).catch(() => undefined);
}

/**
 * Takes the lock, or says nothing is to be done here: another window drains,
 * or there is no spool. Never waits — the window that holds it drains
 * everything there is.
 */
export async function takeDrainLock(
  dirs: SpoolDirs,
  now: number,
  alive: (pid: number) => boolean = processAlive,
  // The signal of the drain that asks: once its guard has given up on it,
  // that drain writes nothing more, and the next one of this window need not
  // wait for it (lib/reentrant-guard.ts).
  signal?: AbandonSignal,
): Promise<DrainLock | undefined> {
  const lock = lockFile(dirs);
  // This very window is draining — unless that drain is one it gave up on.
  const own = ours.get(lock);
  if (own !== undefined && own.signal?.abandoned !== true && now - (holderOf(own.mine)?.at ?? 0) <= LOCK_STALE_MS) return undefined;
  const mine = JSON.stringify({ pid: process.pid, at: now, turn: (seq += 1) });
  ours.set(lock, { mine, signal });
  if (!(await place(lock, mine))) {
    const theirs = await readFile(lock, 'utf8').catch(() => undefined);
    if (theirs === undefined || held(theirs, now, alive)) return forgotten(lock, mine);
    await clear(lock, theirs);
    if (!(await place(lock, mine))) return forgotten(lock, mine);
  }
  return {
    release: async () => {
      forgotten(lock, mine);
      const there = await readFile(lock, 'utf8').catch(() => undefined);
      if (there === mine) await unlink(lock).catch(() => undefined);
    },
  };
}

/** No longer held by this process — unless a later turn of its own has taken it since. */
function forgotten(lock: string, mine: string): undefined {
  if (ours.get(lock)?.mine === mine) ours.delete(lock);
  return undefined;
}
