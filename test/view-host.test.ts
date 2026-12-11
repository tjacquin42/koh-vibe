import { afterEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { MIN_BUSY_MS } from '../src/ui/busy';
import { editorViews, noViews } from '../src/ui/view-host';

describe('the loading indicator around a rescan', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is raised over the sessions view, and held long enough to be seen', async () => {
    vi.useFakeTimers();
    const ran = vi.spyOn(vscode.commands, 'executeCommand');
    let settled = false;
    const busy = editorViews.busy(async () => 'found').finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(MIN_BUSY_MS - 1);
    expect(settled).toBe(false);
    expect(ran.mock.calls).toEqual([['setContext', 'kohVibe.rescanning', true]]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await busy).toBe('found');
    expect(ran.mock.calls.at(-1)).toEqual(['setContext', 'kohVibe.rescanning', false]);
  });

  it('does not exist where no view shows it: the task runs straight through, and nobody waits for a spinner nobody sees', async () => {
    vi.useFakeTimers();
    const ran = vi.spyOn(vscode.commands, 'executeCommand');
    // No timer is advanced: a floor would leave this pending for good.
    expect(await noViews.busy(async () => 'found')).toBe('found');
    expect(ran).not.toHaveBeenCalled();
  });
});
