import { describe, expect, it } from 'vitest';
import type { TabLike } from '../src/claude/panel';
import type { TabPosition } from '../src/claude/reveal';
import { WindowTabs, type WindowTabsDeps } from '../src/claude/window-tabs';
import { TabInputWebview } from './stubs/vscode';

const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const claude = (label: string): TabLike => ({ label, input: new TabInputWebview('mainThreadWebview-claudeVSCodePanel') });
const file = (label: string): TabLike => ({ label, input: { uri: label } });

/** The editor's memento of ONE group holding these Claude panels, in this order (test/dormant.test.ts has the shape). */
function memento(panels: ReadonlyArray<readonly [title: string, sessionId: string]>): string {
  const editors = panels.map(([title, sessionID]) => ({
    id: 'workbench.editors.webviewInput',
    value: JSON.stringify({ providedId: 'claudeVSCodePanel', title, state: JSON.stringify({ sessionID }) }),
  }));
  return JSON.stringify({ serializedGrid: { root: { type: 'leaf', data: { editors } } } });
}

function window(over: Partial<WindowTabsDeps<TabLike>> = {}) {
  const state = {
    raw: memento([
      ['Telegram Alert', ID_A],
      ['List DB STYLE', ID_B],
    ]) as string | undefined,
    tabs: [claude('Telegram Alert'), claude('List DB STYLE')],
    open: [] as string[],
    revealed: [] as TabPosition[],
  };
  const tabs = new WindowTabs<TabLike>({
    memento: async () => state.raw,
    folder: () => '/w',
    open: async () => state.open,
    groups: () => [{ tabs: state.tabs }],
    reveal: async (pos) => {
      state.revealed.push(pos);
      return true;
    },
    ...over,
  });
  return { tabs, state };
}

const ids = (tabs: WindowTabs<TabLike>): string[] => [...tabs.dormant].map((s) => s.id);

describe('WindowTabs — the Claude tabs the editor restored in this window', () => {
  it('lists the restored tabs nothing else accounts for, as conversations of the open folder', async () => {
    const { tabs } = window();
    await tabs.takeStock([]);
    expect([...tabs.dormant]).toMatchObject([
      { id: ID_A, cwd: '/w', title: 'Telegram Alert', dormant: true },
      { id: ID_B, cwd: '/w', title: 'List DB STYLE', dormant: true },
    ]);
    expect(tabs.dormantOf(ID_B)?.title).toBe('List DB STYLE');
  });

  it('leaves out what has a process, an open state file, or no tab on screen any more', async () => {
    const { tabs, state } = window();
    await tabs.takeStock([ID_A]);
    expect(ids(tabs)).toEqual([ID_B]);
    state.open = [ID_B];
    await tabs.takeStock([]);
    expect(ids(tabs)).toEqual([ID_A]);
    // The memento is persisted state: a tab closed a moment ago is still in it.
    state.open = [];
    state.tabs = [claude('List DB STYLE')];
    await tabs.takeStock([]);
    expect(ids(tabs)).toEqual([ID_B]);
  });

  it('holds nothing without a folder, or without a memento to read', async () => {
    const none = window({ folder: () => undefined });
    await none.tabs.takeStock([]);
    expect(ids(none.tabs)).toEqual([]);
    const { tabs, state } = window();
    await tabs.takeStock([]);
    state.raw = undefined;
    await tabs.takeStock([]);
    // Unreadable means "no restored tab", not "keep yesterday's".
    expect(ids(tabs)).toEqual([]);
    expect(tabs.memento).toEqual([]);
    expect(tabs.locate(ID_A)).toBeUndefined();
  });

  it('shows the previous stock until the new one is whole: a render in between must not see an empty window', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let slow = false;
    const { tabs } = window({
      open: async () => {
        if (slow) await held;
        return [];
      },
    });
    await tabs.takeStock([]);
    slow = true;
    const second = tabs.takeStock([]);
    await new Promise((resolve) => setImmediate(resolve));
    // Emptied before the reads, every greyed row whose tab is on screen flickered (mergeDormant).
    expect(ids(tabs)).toEqual([ID_A, ID_B]);
    release();
    await second;
    expect(ids(tabs)).toEqual([ID_A, ID_B]);
  });

  it('keeps a dismissed row out of every later stock, until recalled', async () => {
    const { tabs } = window();
    await tabs.takeStock([]);
    const out = tabs.dismissed;
    tabs.dismiss(ID_A);
    expect(ids(tabs)).toEqual([ID_B]);
    // The very set the rescan holds: it reads it at the last moment, for a removal made while it runs.
    expect(out.has(ID_A)).toBe(true);
    await tabs.takeStock([]);
    expect(ids(tabs)).toEqual([ID_B]);
    tabs.recall();
    await tabs.takeStock([]);
    expect(ids(tabs)).toEqual([ID_A, ID_B]);
  });

  it('drops a row whose conversation now lives in a state file, without dismissing it', async () => {
    const { tabs } = window();
    await tabs.takeStock([]);
    expect(tabs.drop(ID_A)).toBe(true);
    expect(tabs.drop(ID_A)).toBe(false);
    expect(ids(tabs)).toEqual([ID_B]);
    expect(tabs.dismissed.has(ID_A)).toBe(false);
  });

  it('finds the tab of a conversation where it sits now, and brings it to the front', async () => {
    const { tabs, state } = window();
    await tabs.takeStock([]);
    // A file tab opened since, in front: the memento's position is stale, the title still tells.
    state.tabs = [file('a.ts'), ...state.tabs];
    expect(tabs.locate(ID_B)).toEqual({ tab: state.tabs[2], pos: { group: 0, index: 2 } });
    expect(await tabs.reveal(ID_B)).toBe(true);
    expect(state.revealed).toEqual([{ group: 0, index: 2 }]);
    expect(tabs.locate('unknown')).toBeUndefined();
    expect(await tabs.reveal('unknown')).toBe(false);
  });

  it('closes in the background only a tab whose title no other open Claude tab carries', async () => {
    const { tabs, state } = window();
    await tabs.takeStock([]);
    expect(tabs.toClose(ID_A)).toBe(state.tabs[0]);
    // A conversation opened a moment ago under the same title is not in the memento yet.
    state.tabs = [...state.tabs, claude('Telegram Alert')];
    expect(tabs.toClose(ID_A)).toBeUndefined();
    expect(tabs.locate(ID_A)?.tab).toBe(state.tabs[0]);
  });

  it('gives the first tab of a conversation the editor restored twice', async () => {
    const { tabs, state } = window();
    state.raw = memento([
      ['Twice', ID_A],
      ['Twice', ID_A],
    ]);
    state.tabs = [claude('Twice'), claude('Twice')];
    await tabs.takeStock([]);
    expect(ids(tabs)).toEqual([ID_A]);
    expect(tabs.locate(ID_A)?.pos).toEqual({ group: 0, index: 0 });
  });

  it('says the number of Claude tabs moved once, and not for a file tab', async () => {
    const { tabs, state } = window();
    expect(tabs.countMoved()).toBe(false);
    state.tabs = [...state.tabs, file('a.ts')];
    expect(tabs.countMoved()).toBe(false);
    state.tabs = [...state.tabs, claude('New')];
    expect(tabs.countMoved()).toBe(true);
    expect(tabs.countMoved()).toBe(false);
  });
});
