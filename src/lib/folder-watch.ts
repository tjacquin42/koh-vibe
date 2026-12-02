import { watch, type FSWatcher } from 'node:fs';

export interface FolderWatchOptions {
  /** Hear the folders under it too. */
  recursive?: boolean;
  /**
   * Which changes count, by the path the watcher reports — relative to the
   * folder, or `null` when it names none. All of them when absent.
   */
  relevant?: (relative: string | null) => boolean;
  /** How often `onChange` is called whatever was heard. */
  everyMs?: number;
}

/**
 * Calls `onChange` when something moves in a folder — and on a slow timer
 * whatever was heard. Returns what stops it.
 *
 * The timer is not a detail. `fs.watch` can miss a change and say nothing (a
 * network volume, a folder recreated under it); it cannot be set on a folder
 * that does not exist yet; and it dies with the folder it was set on. So the
 * same timer also sets the watcher again whenever there is none. Never
 * throws, and never lets a watcher's error go unlistened: with no listener,
 * that error is an uncaught exception of the whole extension host.
 */
export function watchFolder(dir: string, onChange: () => void, options: FolderWatchOptions = {}): { dispose(): void } {
  const { recursive = false, relevant, everyMs = 5_000 } = options;
  let watcher: FSWatcher | undefined;
  const listen = (): void => {
    if (watcher !== undefined) return;
    try {
      const set = watch(dir, { recursive }, (_event, name) => {
        if (relevant === undefined || relevant(name === null ? null : name.toString())) onChange();
      });
      set.on('error', () => {
        set.close();
        if (watcher === set) watcher = undefined;
      });
      watcher = set;
    } catch {
      // No such folder, for now: the timer tries again.
    }
  };
  listen();
  const timer = setInterval(() => {
    listen();
    onChange();
  }, everyMs);
  return {
    dispose(): void {
      clearInterval(timer);
      watcher?.close();
      watcher = undefined;
    },
  };
}
