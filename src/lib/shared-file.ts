import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/**
 * The write machinery of the state files several windows edit: the folders, the
 * closed history, the settings, the artifact projects (`commitMerged`), and —
 * for the files that are only ever replaced whole, such as the caches — the
 * atomic write alone (`writeAtomic`). Kept in one place so that a fix lands
 * for every file at once: two hand-written copies of it once drifted apart,
 * the precedent that produced `ReentrantGuard`.
 *
 * What lives here is the mechanism only: the per-file queue, the re-read →
 * merge → write-if-unchanged loop, the atomic rename. What "merge" MEANS —
 * three-way for the folders, re-apply for the closed history — stays with each
 * store, passed in as `mergeWith`.
 *
 * There is NO lock between processes, on purpose, so what is guaranteed is
 * stated at `commitMerged`: a reader never sees half a file, and a change
 * another window made is merged rather than overwritten — except in two narrow
 * interleavings, where it can be lost.
 */

/**
 * Maximum number of CHECKED merge rounds (merge → write aside → re-read the
 * file → rename only if it is as the merge assumed). After `MAX_ATTEMPTS`
 * rounds that each found the file changed, one last round merges the freshest
 * content seen and renames it WITHOUT checking: a writer that keeps winning
 * must not make the call fail or loop forever, and the price is the second
 * interleaving described at `commitMerged`.
 */
const MAX_ATTEMPTS = 3;

let seq = 0;

/**
 * Serialises tasks on one file WITHIN THIS PROCESS: two calls started from the
 * same window (e.g. a drop of several sessions at once) never run concurrently
 * with each other, the second waits for the first. Does not protect against
 * ANOTHER window (another process): `commitMerged` handles that with its own
 * re-read just before renaming.
 *
 * The queue never stays stuck on a failing call: `run` can reject (the caller
 * receives the error), but the entry stored in `queues` for the NEXT call is
 * derived from a version of `run` whose rejection is absorbed (`.then(ok, ok)`)
 * — so the next call starts regardless of what happened to the previous one.
 */
const queues = new Map<string, Promise<void>>();

export function withFileQueue<T>(file: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(file) ?? Promise.resolve();
  const settled = previous.then(
    () => undefined,
    () => undefined,
  );
  const run = settled.then(task);
  queues.set(
    file,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

/** An absent or unreadable file reads as `undefined`; the parser decides what that means. */
export async function readRaw(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * Commits the result of `mergeWith` to `file`, re-merging as long as another
 * process writes underneath us — up to `MAX_ATTEMPTS` checked rounds, then one
 * final round that renames without checking (see `MAX_ATTEMPTS`).
 *
 * `mergeWith` receives the freshest raw content observed and must return the
 * full state to write; it is called once per round, so it must be cheap and
 * side-effect free.
 *
 * What is guaranteed: the file is always one complete version, never half of
 * one (written aside, then renamed); and a change another process made before
 * our last read is in what we write, merged by `mergeWith`.
 *
 * What is NOT guaranteed, because the check and the rename are two steps and
 * nothing holds the file between them. Another process's write is lost —
 * overwritten by ours, never the other way round — when it lands:
 * 1. between our check read and our rename, a window of a few milliseconds
 *    in any round; or
 * 2. after the last read of the final, unchecked round, which is every write
 *    that lands while that round runs.
 * The loser is whoever's rename comes first; its caller was told it was saved.
 * A content that merely returns to what we read (another process writing the
 * very same bytes) is not seen as a change, and needs no merge.
 */
export async function commitMerged<S>(
  file: string,
  mergeWith: (latestRaw: string | undefined) => S,
  serialize: (s: S) => string,
): Promise<S> {
  let latestRaw = await readRaw(file);
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const merged = mergeWith(latestRaw);
    const outcome = await writeIfUnchanged(file, serialize(merged), latestRaw);
    if (outcome.committed) return merged;
    latestRaw = outcome.raw;
  }
  const merged = mergeWith(latestRaw);
  await writeAtomic(file, serialize(merged));
  return merged;
}

/**
 * Writes to a temporary file, re-reads the target, and renames only if its
 * content is still the expected one.
 *
 * The outcome is a tagged object, never `raw` alone: the previous inlined
 * versions returned the fresh content directly, with `undefined` meaning
 * "committed" — but `undefined` is ALSO what `readRaw` returns for a file
 * deleted underneath us, and that collision silently dropped the write (the
 * caller believed it committed while the temporary file had been discarded).
 */
async function writeIfUnchanged(
  file: string,
  content: string,
  expectedRaw: string | undefined,
): Promise<{ committed: true } | { committed: false; raw: string | undefined }> {
  const tmp = stagingPath(file);
  try {
    await writeFile(tmp, content, 'utf8');
    const checkRaw = await readRaw(file);
    if (checkRaw === expectedRaw) {
      await rename(tmp, file);
      return { committed: true };
    }
    await unlink(tmp).catch(() => undefined);
    return { committed: false, raw: checkRaw };
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

/**
 * Replaces `file` with `content` in one step: written beside it, then renamed
 * over it. A reader — another window, a hook — sees the old file or the new
 * one, never half of one. Fails if the file cannot be put in place, and
 * leaves nothing behind then.
 *
 * The one way a file shared between windows is written, whether or not it is
 * merged first: hand-written copies staged under the process id alone, and
 * two writers of one process then shared a staging file.
 */
export async function writeAtomic(file: string, content: string): Promise<void> {
  const tmp = stagingPath(file);
  try {
    await writeFile(tmp, content, 'utf8');
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

/**
 * Where a file is staged: beside it — a rename is only atomic within one
 * volume — under a name no other writer can pick, this process's other
 * writers included. `.tmp-` is what every reader of these folders skips.
 */
function stagingPath(file: string): string {
  return join(dirname(file), `.tmp-${basename(file)}-${process.pid}-${(seq += 1)}`);
}
