import type { Snapshot } from '../shared/protocol';
import type { CloudActions } from './cloud';
import type { Disposable } from './watch';
import type { ViewState } from './view-state';

/** How often the routines are read again while one runs and their tab shows. */
const RUN_POLL_MS = 30_000;

/**
 * A routine running (15/11): its list is read again every 30 s while its tab
 * shows, so the run's end shows soon after it happens. The cache file it
 * writes is what rebuilds the views.
 */
export function pollRunningRoutines(deps: { view: ViewState; cloud: Pick<CloudActions, 'refresh'>; current(): Pick<Snapshot, 'routines'> | undefined }, everyMs: number = RUN_POLL_MS): Disposable {
  const poll = setInterval(() => {
    const running = deps.current()?.routines?.items.some((r) => r.runningSince !== undefined) === true;
    if (running && deps.view.showing('routines')) void deps.cloud.refresh('routines', true);
  }, everyMs);
  return { dispose: () => clearInterval(poll) };
}
