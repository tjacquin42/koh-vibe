import { describe, expect, it } from 'vitest';
import { ViewState } from '../src/host/view-state';

describe('what the open views show', () => {
  it('has a tab as long as one view shows it, and no longer', () => {
    const state = new ViewState();
    const sidebar = {};
    const cockpit = {};
    expect(state.showing('usage')).toBe(false);
    state.show(sidebar, 'usage');
    state.show(cockpit, 'usage');
    state.show(sidebar, 'processes');
    expect([state.showing('usage'), state.showing('processes')]).toEqual([true, true]);
    state.show(cockpit, undefined);
    expect([state.showing('usage'), state.showing('processes')]).toEqual([false, true]);
  });

  it('takes the sheet and the cockpit with the last cockpit', () => {
    const state = new ViewState();
    state.cockpitOpen = true;
    state.sheetFor = 'a';
    state.pendingSheet = 'b';
    state.closeCockpit();
    expect([state.cockpitOpen, state.sheetFor, state.pendingSheet]).toEqual([false, undefined, undefined]);
  });
});
