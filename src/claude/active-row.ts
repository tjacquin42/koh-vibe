import type { ClaudeTab } from './dormant';
import type { OpenedHere } from './opened-here';
import { isClaudeTabAt, sessionOfClaudeTab, type GroupLike, type TabPosition } from './reveal';

export interface ActiveRowDeps {
  /** A hidden list has nothing to show, and selecting in it would unfold it. */
  visible(): boolean;
  groups(): readonly GroupLike[];
  /** Where the active tab sits among `groups()`; `undefined` without one. */
  active(): TabPosition | undefined;
  /** The editor's memento of its Claude tabs — the only table that links a tab to its conversation. */
  memento(): readonly ClaudeTab[];
  /**
   * Selects the row of a conversation, without taking the keyboard: the
   * cursor must stay where one is typing. `false` when the list has no such row.
   */
  select(sessionId: string): boolean;
  now(): number;
}

/**
 * The reverse gesture of clicking a row: the tab the user just chose points
 * to its conversation on the dashboard.
 *
 * Nothing happens when the active tab is not a conversation, nor when nobody
 * can name it yet: better to select nothing than the wrong row.
 */
export class ActiveRow {
  private last: string | undefined;

  constructor(
    private readonly opened: OpenedHere,
    private readonly deps: ActiveRowDeps,
  ) {}

  /** To be called whenever the active tab may have changed: a tab, a group, the list becoming visible. */
  follow(): void {
    if (!this.deps.visible()) return;
    const groups = this.deps.groups();
    const at = this.deps.active();
    const tab = at === undefined ? undefined : groups[at.group]?.tabs[at.index];
    // What this window opened itself first, the memento next — deduplicated
    // by session, so that a fresh entry replaces its own rather than
    // competing with it: the memento is persisted state, and where it still
    // places a conversation another tab may sit by now.
    const learned = this.opened.entries();
    const learnedIds = new Set(learned.map((e) => e.sessionId));
    const tabs = [...learned, ...this.deps.memento().filter((m) => !learnedIds.has(m.sessionId))];
    const resolved = at === undefined ? undefined : sessionOfClaudeTab(tabs, groups, at);
    // `undefined` as soon as the active tab is not a conversation: this is
    // what leaves a wait open for as long as the requested panel takes to appear.
    const active = at !== undefined && tab !== undefined && isClaudeTabAt(groups, at) ? { title: tab.label, ...at } : undefined;
    const id = this.opened.observe(resolved, active, this.deps.now());
    if (id === undefined) {
      // Start over: coming back to the tab after a detour through a file must
      // select its row again, even if nothing moved in between.
      this.last = undefined;
      return;
    }
    if (id !== this.last && this.deps.select(id)) this.last = id;
  }
}
