import { toClosedEntry, type ClosedEntry } from '../closed/model';
import type { Session } from '../events/types';
import type { FiledNow } from '../spool/persist';

export interface ClickDeps {
  /**
   * Brings this window's restored tab to the front by its position
   * (claude/window-tabs.ts); `false` when it cannot be told apart.
   */
  revealTab(id: string): Promise<boolean>;
  /** Whether the conversation ever got a message: whether there is anything to resume. */
  hasTranscript(s: Session): Promise<boolean>;
  /** Brings an ended conversation back (closed/reopen.ts decides how). */
  bringBack(entry: ClosedEntry): Promise<void>;
  filed: FiledNow;
  /** Removes the row for good (close/rows.ts). */
  remove(id: string): Promise<void>;
  acknowledge(s: Session): Promise<void>;
  /** Asks the window that holds the conversation to show its tab (focus/broker.ts). */
  request(s: Session): Promise<void>;
}

/**
 * What a click did — the caller owes the user a word on two of them:
 * `unlocated`, a restored tab this window cannot tell apart, and `empty`, an
 * ended conversation with nothing to resume.
 */
export type ClickOutcome = 'revealed' | 'unlocated' | 'reopening' | 'empty' | 'focused';

/**
 * A click on a conversation, taken as the list shows it — a restored tab is
 * only known to the window it sits in.
 */
export async function clickSession(s: Session, deps: ClickDeps): Promise<ClickOutcome> {
  // A restored tab is right there in the tab bar: bring it to the front.
  // Never the Claude Code command, even when the tab cannot be told apart: it
  // would open the conversation a second time, or a blank one.
  if (s.dormant === true) return (await deps.revealTab(s.id).catch(() => false)) ? 'revealed' : 'unlocated';
  // An ended conversation is brought back, not focused: the same three-way
  // decision the closed history uses (closed/reopen.ts) — a tab in the window
  // that holds the project, a terminal, or an explanation.
  if (s.endedAt !== undefined) {
    if (await deps.hasTranscript(s)) {
      await deps.bringBack(toClosedEntry(s, s.endedAt));
      return 'reopening';
    }
    // Nothing to resume: the row should not even be here (the rescan drops
    // such rows) — unless a folder holds it, and then it stays where it was put.
    if (!(await deps.filed())(s.id)) await deps.remove(s.id);
    return 'empty';
  }
  // The click acknowledges unconditionally (« click on the session »),
  // whichever window holds the project — claiming it only governs the
  // passive acknowledgement of a view becoming visible (focus/acknowledge.ts).
  // Neither step waits for the other, nor fails it.
  await Promise.all([deps.acknowledge(s).catch(() => undefined), deps.request(s).catch(() => undefined)]);
  return 'focused';
}
