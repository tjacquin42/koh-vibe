import type { Session } from '../events/types';
import { dormantSessions, parseEditorMemento, type ClaudeTab } from './dormant';
import { isClaudeTab, type TabLike } from './panel';
import { locateClaudeTab, locateClaudeTabToClose, type TabPosition } from './reveal';

/** What a window's tabs are read from — the editor itself, or plain objects in a test. */
export interface WindowTabsDeps<T extends TabLike> {
  /**
   * The editor's own memory of its tabs, raw (claude/dormant.ts) — the one
   * place that knows a restored Claude tab nobody has opened. `undefined`
   * when there is none to read.
   */
  memento(): Promise<string | undefined>;
  /** The folder this window has open: where a conversation known by its tab alone is taken to run. */
  folder(): string | undefined;
  /** The conversations whose state file says open. */
  open(): Promise<readonly string[]>;
  /** The window's editor groups, as they are now. */
  groups(): readonly { readonly tabs: readonly T[] }[];
  /** Brings the tab at a position to the front (claude/reveal.ts). */
  reveal(pos: TabPosition): Promise<boolean>;
}

/**
 * The Claude tabs THIS window was restored with, and what the user removed
 * from its list. In memory only: no file says either, which is why another
 * window cannot answer for this one.
 */
export class WindowTabs<T extends TabLike> {
  private readonly rows = new Map<string, Session>();
  private readonly out = new Set<string>();
  // Where each conversation's restored tab sits, so that a click brings THAT
  // tab to the front — and the whole memento in order, which is what tells
  // two tabs of one title apart (claude/reveal.ts).
  private readonly tabOf = new Map<string, ClaudeTab>();
  private tabs: readonly ClaudeTab[] = [];
  private claudeTabs: number;

  constructor(private readonly deps: WindowTabsDeps<T>) {
    this.claudeTabs = this.count();
  }

  /** The conversations that exist only as a restored tab (claude/dormant.ts). */
  get dormant(): Iterable<Session> {
    return this.rows.values();
  }

  dormantOf(id: string): Session | undefined {
    return this.rows.get(id);
  }

  /** Every Claude tab of the memento, in its order. */
  get memento(): readonly ClaudeTab[] {
    return this.tabs;
  }

  /**
   * The rows the user removed, out until the window reloads — or until
   * `recall`. The set itself, not a copy: a rescan under way reads it at the
   * last moment, for a removal made while it runs (claude/rescan.ts).
   */
  get dismissed(): ReadonlySet<string> {
    return this.out;
  }

  /**
   * Takes stock of the restored tabs. `live` are the conversations that have
   * a process.
   *
   * NOTHING is published before every read has finished, and that is the
   * whole discipline of this function. A render consults `dormant` at the
   * instant it runs, and `mergeDormant` is what keeps a conversation marked
   * ended but whose tab is still on screen from showing greyed. Emptying the
   * rows first and filling them after the reads made that intermediate state
   * visible: any render landing in the gap saw nothing to revive and greyed
   * EVERY such row for a frame. Putting a conversation to sleep fires three
   * renders in a burst — the state write, the tab closing, and the command's
   * own — which is what made the flicker easy to catch.
   *
   * With nothing to read the stock is empty: an unreadable memento means "no
   * restored tab", not "keep yesterday's".
   */
  async takeStock(live: Iterable<string>): Promise<void> {
    const folder = this.deps.folder();
    const raw = folder === undefined ? undefined : await this.deps.memento();
    if (folder === undefined || raw === undefined) return this.publish([], []);
    // Known: what has a process, or an OPEN state file. An ended one does not
    // count — its restored tab makes it dormant, not closed (mergeDormant).
    const known = new Set([...live, ...(await this.deps.open()), ...this.out]);
    const labels = new Set(this.claudeTabsNow().map((t) => t.label));
    const tabs = parseEditorMemento(raw);
    this.publish(tabs, dormantSessions(tabs, labels, known, folder));
  }

  private publish(tabs: readonly ClaudeTab[], sessions: readonly Session[]): void {
    this.tabs = tabs;
    this.tabOf.clear();
    for (const t of tabs) if (!this.tabOf.has(t.sessionId)) this.tabOf.set(t.sessionId, t);
    this.rows.clear();
    for (const s of sessions) this.rows.set(s.id, s);
  }

  /**
   * The row leaves and stays out: its tab was closed, or the user removed it.
   * Marked for every conversation, restored or not — a removed state file is
   * exactly what a rescan brings back while the process still runs.
   */
  dismiss(id: string): void {
    this.rows.delete(id);
    this.out.add(id);
  }

  /** The row goes because the conversation now lives in a state file; `false` when it was not a restored one. */
  drop(id: string): boolean {
    return this.rows.delete(id);
  }

  /** Lets every dismissed conversation come back at the next stock. */
  recall(): void {
    this.out.clear();
  }

  /** The tab of a conversation, when it can be told which one it is. */
  locate(id: string): { tab: T; pos: TabPosition } | undefined {
    return this.find(id, locateClaudeTab);
  }

  /**
   * The tab of a conversation this window may close in the background — the
   * expiry of a temporary conversation. Stricter than `locate`: see
   * `locateClaudeTabToClose`.
   */
  toClose(id: string): T | undefined {
    return this.find(id, locateClaudeTabToClose)?.tab;
  }

  /**
   * Brings a restored tab to the front, by its position — never through the
   * Claude Code command, which opens a second tab for a conversation it has
   * not registered yet, and a BLANK one when its list does not hold the id.
   * `false` when the tab cannot be told apart.
   */
  async reveal(id: string): Promise<boolean> {
    const found = this.locate(id);
    return found !== undefined && (await this.deps.reveal(found.pos));
  }

  /**
   * Whether the number of Claude tabs moved since the last look. A tab opened
   * or closed changes the stock; the editor's event fires on every tab switch
   * too, and reading its memory is not free.
   */
  countMoved(): boolean {
    const count = this.count();
    if (count === this.claudeTabs) return false;
    this.claudeTabs = count;
    return true;
  }

  private find(id: string, locate: typeof locateClaudeTab): { tab: T; pos: TabPosition } | undefined {
    const want = this.tabOf.get(id);
    if (want === undefined) return undefined;
    const groups = this.deps.groups();
    const pos = locate(groups, want, this.tabs);
    const tab = pos === undefined ? undefined : groups[pos.group]?.tabs[pos.index];
    return pos === undefined || tab === undefined ? undefined : { tab, pos };
  }

  private claudeTabsNow(): T[] {
    return this.deps.groups().flatMap((g) => g.tabs.filter(isClaudeTab));
  }

  private count(): number {
    return this.claudeTabsNow().length;
  }
}
