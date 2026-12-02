import { describe, expect, it } from 'vitest';
import { ActiveRow } from '../src/claude/active-row';
import type { ClaudeTab } from '../src/claude/dormant';
import { OpenedHere, PENDING_OPEN_MS } from '../src/claude/opened-here';
import type { TabLike } from '../src/claude/panel';
import type { TabPosition } from '../src/claude/reveal';
import { TabInputWebview } from './stubs/vscode';

const claude = (label: string): TabLike => ({ label, input: new TabInputWebview('mainThreadWebview-claudeVSCodePanel') });
const file = (label: string): TabLike => ({ label, input: { uri: label } });

function editor() {
  const state = {
    visible: true,
    tabs: [file('a.ts'), claude('Alpha'), claude('Beta')] as TabLike[],
    active: undefined as TabPosition | undefined,
    memento: [
      { sessionId: 'A', title: 'Alpha', group: 0, index: 1 },
      { sessionId: 'B', title: 'Beta', group: 0, index: 2 },
    ] as ClaudeTab[],
    rows: new Set(['A', 'B', 'S']),
    selected: [] as string[],
    now: 1_000,
  };
  const opened = new OpenedHere();
  const row = new ActiveRow(opened, {
    visible: () => state.visible,
    groups: () => [{ tabs: state.tabs }],
    active: () => state.active,
    memento: () => state.memento,
    select: (id) => {
      if (!state.rows.has(id)) return false;
      state.selected.push(id);
      return true;
    },
    now: () => state.now,
  });
  const activate = (index: number | undefined): void => {
    state.active = index === undefined ? undefined : { group: 0, index };
    row.follow();
  };
  return { state, opened, activate };
}

describe('ActiveRow — the tab the user chose points to its conversation in the list', () => {
  it('selects the row of the conversation whose tab becomes active', () => {
    const { state, activate } = editor();
    activate(1);
    activate(2);
    expect(state.selected).toEqual(['A', 'B']);
  });

  it('selects nothing while the list is hidden: selecting would unfold it', () => {
    const { state, activate } = editor();
    state.visible = false;
    activate(1);
    expect(state.selected).toEqual([]);
  });

  it('selects once for a tab that stays active, and again after a detour through a file', () => {
    const { state, activate } = editor();
    activate(1);
    activate(1);
    expect(state.selected).toEqual(['A']);
    activate(0);
    activate(1);
    expect(state.selected).toEqual(['A', 'A']);
    activate(undefined);
    activate(1);
    expect(state.selected).toEqual(['A', 'A', 'A']);
  });

  it('tries again later for a conversation the list does not show yet', () => {
    const { state, activate } = editor();
    state.rows.delete('A');
    activate(1);
    state.rows.add('A');
    activate(1);
    expect(state.selected).toEqual(['A']);
  });

  it('names the tab this window just asked for, which the memento does not know yet', () => {
    const { state, opened, activate } = editor();
    state.tabs = [...state.tabs, claude('Claude Code')];
    opened.opening('S', state.now);
    activate(3);
    expect(state.selected).toEqual(['S']);
  });

  it('lets what this window learned replace the memento\'s own entry for that conversation, rather than compete with it', () => {
    const { state, opened, activate } = editor();
    // The memento still places S where it sat under its first title…
    state.memento = [...state.memento, { sessionId: 'S', title: 'Claude Code', group: 0, index: 3 }];
    // …while this window saw it reopen elsewhere, under the title it has since.
    state.tabs = [file('a.ts'), claude('Alpha'), claude('Beta'), claude('Claude Code'), claude('Named since')];
    opened.opening('S', state.now);
    activate(4);
    activate(1);
    expect(state.selected).toEqual(['S', 'A']);
    // A new conversation now sits where the memento remembers S. Past the wait, nobody can name it:
    // the stale entry must not.
    state.now += PENDING_OPEN_MS + 1;
    activate(3);
    expect(state.selected).toEqual(['S', 'A']);
  });
});
