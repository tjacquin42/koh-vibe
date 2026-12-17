/**
 * Runs `task` over every item, at most `limit` at a time, and resolves once
 * all are done. A place freed is taken at once by the next item — there are
 * no batches waiting for their slowest member.
 *
 * For work that is cheap one at a time and costly all at once: every file of
 * a folder read together holds as many descriptors and buffers as there are
 * files.
 *
 * The first task that fails fails the whole, and nothing is started after
 * it; those already in flight finish on their own.
 */
export async function forEachLimit<T>(items: Iterable<T>, limit: number, task: (item: T) => Promise<void>): Promise<void> {
  const queue = items[Symbol.iterator]();
  let failed = false;
  const worker = async (): Promise<void> => {
    for (let next = queue.next(); !failed && next.done !== true; next = queue.next()) {
      try {
        await task(next.value);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, limit) }, worker));
}

/** The same, keeping what each task returns — in the order of the items, whatever order they finish in. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  await forEachLimit(items.entries(), limit, async ([index, item]) => {
    out[index] = await task(item);
  });
  return out;
}
