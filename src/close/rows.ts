import type { Session } from '../events/types';

/** What taking a row off the list touches. */
export interface RowDeps {
  /** This window's restored tabs, and what its user removed (claude/window-tabs.ts). */
  tabs: { dormantOf(id: string): Session | undefined; dismiss(id: string): void };
  read(id: string): Promise<Session | undefined>;
  removeFile(id: string): Promise<void>;
  /** Marks the state file hidden, in place (spool/persist.ts `hideSession`). */
  hide(id: string): Promise<unknown>;
  render(): Promise<void>;
}

/** The row of a tab just closed: gone for good, and never back through the memento. */
export async function removeRow(id: string, deps: RowDeps): Promise<void> {
  // Marked BEFORE the file goes, and for every row rather than the dormant
  // ones alone: a removed file is exactly what the rescan brings back, and
  // the tab this removal has just closed is itself what starts one — its
  // process is still registered, and still alive, for a moment or for good.
  deps.tabs.dismiss(id);
  await deps.removeFile(id);
  await deps.render();
}

/**
 * Takes a conversation off the list, closing nothing and archiving nothing.
 *
 * Three kinds of row, three ways out. An ended one is removed for good —
 * nothing runs behind it, and the file a restored tab sat over goes the same
 * way. An open one is hidden, not removed: a removed file is exactly what the
 * rescan brings back. A restored tab with no file at all leaves this window's
 * memory, and stays out. The folder assignment is kept either way: a
 * conversation that comes back comes back where it was filed.
 *
 * The file tells before the window's memory of a restored tab does: that
 * memory is only as fresh as the last stock taken, and a tab woken since has
 * a conversation at work behind it. Asked first, it left such a row where it
 * was — neither hidden nor removed.
 */
export async function forgetRow(id: string, deps: RowDeps): Promise<void> {
  const s = await deps.read(id);
  if (s?.endedAt !== undefined) return removeRow(id, deps);
  if (s !== undefined) await deps.hide(id);
  else if (deps.tabs.dormantOf(id) !== undefined) deps.tabs.dismiss(id);
  await deps.render();
}
