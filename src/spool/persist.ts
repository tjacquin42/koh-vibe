import { link, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpoolDirs } from '../paths';
import { isOrigin, isStatus, type Session } from '../events/types';
import { isErrnoException } from '../lib/errno';
import { isRecord } from '../lib/json';

export async function ensureDirs(dirs: SpoolDirs): Promise<void> {
  for (const dir of [dirs.events, dirs.sessions, dirs.requests, dirs.rejected, dirs.backups, dirs.locks]) {
    await mkdir(dir, { recursive: true });
  }
}

/** How long an event set aside in `rejected/` is kept for whoever wants to know why. */
export const REJECTED_KEPT_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Removes what has sat in `rejected/` for longer than `REJECTED_KEPT_MS`, and
 * says how many files went. What cannot be read is kept rather than dropped —
 * it is the only trace of a payload this version did not understand — but
 * nothing ever read it back, and nothing bounded it: one file per malformed
 * event, two when a reason was written beside it, for the life of the
 * machine. Never fails: a folder that is not there holds nothing to remove.
 */
export async function pruneRejected(dirs: SpoolDirs, now: number): Promise<number> {
  let names: string[];
  try {
    names = await readdir(dirs.rejected);
  } catch {
    return 0;
  }
  const gone = await Promise.all(
    names.map(async (name) => {
      const path = join(dirs.rejected, name);
      try {
        if (now - (await stat(path)).mtimeMs <= REJECTED_KEPT_MS) return false;
        await unlink(path);
        return true;
      } catch {
        // Removed by another window between the listing and here.
        return false;
      }
    }),
  );
  return gone.filter(Boolean).length;
}

// `process.pid` alone is not unique per call: this function is exported
// and reusable, nothing guarantees a caller serializes it (today
// SpoolWatcher.tick() does, but that is a property of the caller, not of
// the function). Same synchronous counter as `appendLocalEvent`.
let writeSessionSeq = 0;

/**
 * What a session leaves on disk.
 *
 * `dormant` is not a state of the conversation: it is what THIS window
 * knows about its tab, recomputed on every render from the editor's memento
 * (claude/dormant.ts). Written, it would outlive the closing of the tab it
 * describes, and the conversation would remain forever "a restored tab": a
 * click would try to bring to the front a tab that no longer exists, and
 * it would become impossible to reopen.
 *
 * The rule is enforced at the gates — the two functions that write and the
 * two that read — rather than at the callers: it takes only one that
 * forgets, and that has happened. Applying it on read too heals files that
 * an earlier version had already marked, instead of waiting for a manual
 * repair.
 */
function persisted(s: Session): Session {
  const { dormant: _perWindow, ...rest } = s;
  return rest;
}

/** Where a session's state lives. */
function fileOf(dirs: SpoolDirs, id: string): string {
  return join(dirs.sessions, `${id}.json`);
}

/**
 * Writes a session beside its place, under a name of its own, and says
 * where: the first half of an atomic write. What follows — a rename over the
 * target, or a link that refuses to replace it — is the caller's choice.
 */
async function staged(dirs: SpoolDirs, s: Session): Promise<string> {
  const seq = (writeSessionSeq += 1);
  const tmp = join(dirs.sessions, `.tmp-${s.id}-${process.pid}-${seq}`);
  await writeFile(tmp, JSON.stringify(persisted(s)), 'utf8');
  return tmp;
}

/**
 * Atomic write: a concurrent reader sees the old file or the new one,
 * never a half-written file.
 */
export async function writeSession(dirs: SpoolDirs, s: Session): Promise<void> {
  await rename(await staged(dirs, s), fileOf(dirs, s.id));
}

/**
 * Writes a session ONLY if none exists under that id, and says whether it did.
 *
 * `writeSession` replaces; this one refuses. It is what a rescan needs: the
 * file may appear between "is it there?" and "then write it" — a drain in
 * another window reducing a hook of that very session — and replacing it
 * would trade a real state (running, seven tools in) for an idle skeleton.
 * `link` is the atomic exclusive create: the target either appears complete
 * or not at all, and EEXIST is the honest answer rather than an error. The
 * temporary file is removed either way.
 */
export async function createSession(dirs: SpoolDirs, s: Session): Promise<boolean> {
  const tmp = await staged(dirs, s);
  try {
    await link(tmp, fileOf(dirs, s.id));
    return true;
  } catch (err) {
    if (isErrnoException(err) && err.code === 'EEXIST') return false;
    throw err;
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
}

/**
 * Marks a session hidden, in place, and says whether there was one to mark.
 *
 * Hidden rather than removed: a removed file is exactly what the rescan looks
 * for, and the row would be back on the next pass — while the process it
 * describes still runs. The flag survives on disk until a hook clears it
 * (`reduce`) or `SessionEnd` removes the file.
 */
export async function hideSession(dirs: SpoolDirs, id: string): Promise<boolean> {
  const current = await readSession(dirs, id);
  if (current === undefined) return false;
  await writeSession(dirs, { ...current, hidden: true });
  return true;
}

/**
 * Which conversations a folder holds (groups/model.ts `isFiled`), as the
 * shared file says right now. Read once, then asked of as many ids as a pass
 * needs: the answer costs reading and parsing the folders file, and a cap
 * over fifty ended rows used to ask it fifty times.
 */
export type FiledNow = () => Promise<(sessionId: string) => boolean>;

/**
 * Keeps at most `max` ended conversations — the most recently ended ones —
 * and removes the rest. Open conversations are never candidates, and neither
 * is a filed one: it is not even counted against the cap. Each candidate is
 * re-read just before removal, like every decision in this module: an entry
 * brought back to life meanwhile is not an ended one any more. Returns the
 * ids removed.
 */
export async function capEndedSessions(dirs: SpoolDirs, max: number, filed?: FiledNow): Promise<string[]> {
  const [all, isFiled] = await Promise.all([readSessions(dirs), filed?.()]);
  const ended: Array<Session & { endedAt: number }> = [];
  for (const s of all.values()) {
    if (s.endedAt === undefined || isFiled?.(s.id) === true) continue;
    ended.push({ ...s, endedAt: s.endedAt });
  }
  ended.sort((a, b) => b.endedAt - a.endedAt || (a.id < b.id ? -1 : 1));
  const removed: string[] = [];
  for (const s of ended.slice(max)) {
    const current = await readSession(dirs, s.id);
    if (current === undefined || current.endedAt === undefined) continue;
    await removeSession(dirs, s.id);
    removed.push(s.id);
  }
  return removed;
}

/**
 * Removes the ended rows that have nothing to resume — a conversation that
 * never got a message, or one whose transcript Claude Code has since swept
 * away — unless a folder holds them: a filed conversation stays where the
 * user put it, resumable or not. Returns the ids removed.
 */
export async function dropEndedWithoutTranscript(
  dirs: SpoolDirs,
  hasTranscript: (s: Session) => Promise<boolean>,
  filed: FiledNow,
): Promise<string[]> {
  const removed: string[] = [];
  // Asked at the first row that has nothing to resume, and only then: most
  // passes find none.
  let isFiled: ((sessionId: string) => boolean) | undefined;
  for (const s of (await readSessions(dirs)).values()) {
    if (s.endedAt === undefined || (await hasTranscript(s))) continue;
    isFiled ??= await filed();
    if (isFiled(s.id)) continue;
    await removeSession(dirs, s.id);
    removed.push(s.id);
  }
  return removed;
}

export async function removeSession(dirs: SpoolDirs, id: string): Promise<void> {
  try {
    await unlink(fileOf(dirs, id));
  } catch {
    // already removed by another window: harmless
  }
}

function isSession(v: unknown): v is Session {
  return (
    isRecord(v) &&
    typeof v['id'] === 'string' &&
    typeof v['cwd'] === 'string' &&
    typeof v['project'] === 'string' &&
    isOrigin(v['origin']) &&
    isStatus(v['status']) &&
    typeof v['toolCount'] === 'number' &&
    typeof v['lastEventAt'] === 'number'
  );
}

/**
 * The session a state file holds, or nothing: unreadable, not a session, or
 * one that names another id than its file — the file's name is what every
 * later read and write of that session goes by.
 *
 * `dormant` is ignored on read just as it is never written: a file left by a
 * version that still wrote the flag heals itself, instead of waiting for a
 * manual repair. The invariant only holds if it is total — forbidding the
 * write repairs nothing of what is already written.
 */
async function readFileOf(dirs: SpoolDirs, id: string): Promise<Session | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(fileOf(dirs, id), 'utf8'));
    return isSession(parsed) && parsed.id === id ? persisted(parsed) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a single session by id, without listing all of `sessions/`. This is
 * the read path used to reduce an event: reread this session's state right
 * before reducing it, rather than holding it from a snapshot taken before a
 * sequence of `await`s (see `drain`).
 */
export function readSession(dirs: SpoolDirs, id: string): Promise<Session | undefined> {
  return readFileOf(dirs, id);
}

/**
 * Every session on disk, by id. The files are read together rather than one
 * after the other: this runs at every render, in every window, over a
 * hundred files on a machine that has been used for a while. An unreadable
 * one is left out — it will be rewritten on the next event.
 */
export async function readSessions(dirs: SpoolDirs): Promise<Map<string, Session>> {
  let names: string[];
  try {
    names = await readdir(dirs.sessions);
  } catch {
    return new Map();
  }
  const ids = names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length));
  const read = await Promise.all(ids.map((id) => readFileOf(dirs, id)));
  return new Map(read.flatMap((s) => (s === undefined ? [] : [[s.id, s] as const])));
}
