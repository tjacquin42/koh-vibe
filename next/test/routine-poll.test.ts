import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../src/shared/protocol';

type Lists = Pick<Snapshot, 'routines'>;
import { pollRunningRoutines } from '../src/host/routine-poll';
import { ViewState } from '../src/host/view-state';

const routine = (runningSince: number | undefined) => ({ id: 'r', name: 'Daily', enabled: true, group: 'today' as const, repos: [], spent: false, ...(runningSince === undefined ? {} : { runningSince }) });
const snapshot = (running: boolean): Lists => ({ routines: { at: 0, items: [routine(running ? 1 : undefined)] } });

let asked: string[];
let view: ViewState;
beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  view = new ViewState();
});
afterEach(() => vi.useRealTimers());

const poll = (current: () => Lists | undefined) =>
  pollRunningRoutines({ view, cloud: { refresh: async (what, force) => void asked.push(`${what}:${force}`) }, current }, 30_000);

describe('the routines, read again while one runs (15/11)', () => {
  it('asks claude.ai every period while a routine runs and its tab shows, to see the run end', () => {
    view.show({}, 'routines');
    const p = poll(() => snapshot(true));
    vi.advanceTimersByTime(30_000);
    vi.advanceTimersByTime(30_000);
    expect(asked).toEqual(['routines:true', 'routines:true']);
    p.dispose();
  });

  it('asks nothing when none runs, when the tab is not shown, or before any list', () => {
    const sidebar = {};
    view.show(sidebar, 'routines');
    const idle = poll(() => snapshot(false));
    const none = poll(() => undefined);
    vi.advanceTimersByTime(60_000);
    idle.dispose();
    none.dispose();
    view.show(sidebar, 'usage');
    const hidden = poll(() => snapshot(true));
    vi.advanceTimersByTime(60_000);
    hidden.dispose();
    expect(asked).toEqual([]);
  });

  it('stops when disposed', () => {
    view.show({}, 'routines');
    poll(() => snapshot(true)).dispose();
    vi.advanceTimersByTime(120_000);
    expect(asked).toEqual([]);
  });
});
