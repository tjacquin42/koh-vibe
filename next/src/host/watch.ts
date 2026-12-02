import { sep } from 'node:path';
import { watchFolder } from '../../../src/lib/folder-watch';

export interface Disposable {
  dispose(): void;
}

export interface WatchOptions {
  /** Quiet time before a burst of changes triggers one rebuild. */
  debounceMs?: number;
  /**
   * A rebuild on a timer as well. `fs.watch` can miss changes (a directory
   * recreated under it, a network volume) and says nothing when it does; the
   * poll caps how stale the view can get.
   */
  pollMs?: number;
}

/**
 * The spool (`events/`) churns with every hook and means nothing to the view
 * until the engine drains it into `sessions/` — which is watched. Temporary files are
 * the other half of an atomic write; the rename that follows is what counts.
 */
export function isRelevant(relative: string | null): boolean {
  if (relative === null) return true;
  const first = relative.split(sep)[0] ?? '';
  if (first === 'events' || first === 'backups' || first === 'locks') return false;
  const base = relative.split(sep).pop() ?? '';
  return !base.startsWith('.tmp-');
}

/**
 * Calls `onChange` after koh-vibe's state changes — a burst of changes once,
 * when it has gone quiet — and on a slow timer besides. Never throws: a home
 * that does not exist yet just means nothing heard until it does
 * (src/lib/folder-watch.ts).
 */
export function watchHome(home: string, onChange: () => void, opts: WatchOptions = {}): Disposable {
  const debounceMs = opts.debounceMs ?? 120;
  let timer: NodeJS.Timeout | undefined;
  const fire = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      onChange();
    }, debounceMs);
  };
  const watching = watchFolder(home, fire, { recursive: true, relevant: isRelevant, everyMs: opts.pollMs ?? 5_000 });
  return {
    dispose(): void {
      if (timer !== undefined) clearTimeout(timer);
      watching.dispose();
    },
  };
}
