import type { Session } from '../events/types';

/** How long a conversation left out of every folder stays without activity. */
export const TEMPORARY_TTL_MS = 24 * 60 * 60 * 1000;

/** What leaves with the day: ended rows to remove, open ones whose tab to close. */
export interface Expiry {
  remove: Session[];
  close: Session[];
}

/**
 * The temporary conversations that have run their course: not filed in any
 * folder, and nothing happened in them for `ttl`. A folder is a keep — the
 * user sorted it, it stays whatever its age.
 *
 * A tab the editor restored and nobody has shown since is dormant. Alone —
 * no state file behind it — it is dated zero (claude/dormant.ts): it has no
 * age to count, and stays. Over a conversation the spool knows, it keeps that
 * conversation's last activity, and that age counts like any other (26/11):
 * skipping every dormant row kept three day-old conversations in the list for
 * as long as their restored tabs stayed in the tab bar.
 *
 * An ended one is removed: nothing runs behind it. An open one leaves WITH its
 * tab, or not at all. It used to be hidden while its tab stayed open, and the
 * tab outlived its row — on screen, and out of reach of the dashboard. So it
 * is closed only when this window can tell its tab apart (`located`), never
 * through a reveal that would pull it to the front under the user's typing;
 * failing that, the row stays in the list, where a click can still close it.
 *
 * A row hidden by that old rule is still considered for the close, so the
 * orphans it left behind go too. A hidden one with nothing to close is left
 * as it is.
 */
export function temporaryToExpire(
  sessions: Iterable<Session>,
  filed: (sessionId: string) => boolean,
  located: (sessionId: string) => boolean,
  now: number,
  ttl: number = TEMPORARY_TTL_MS,
): Expiry {
  const out: Expiry = { remove: [], close: [] };
  for (const s of sessions) {
    if (s.dormant === true && s.lastEventAt === 0) continue;
    if (filed(s.id)) continue;
    if (now - s.lastEventAt <= ttl) continue;
    if (s.endedAt !== undefined) {
      if (s.hidden !== true) out.remove.push(s);
    } else if (located(s.id)) out.close.push(s);
  }
  return out;
}

export interface ExpireDeps {
  /** Takes the conversation's state off the disk. */
  remove(sessionId: string): Promise<void>;
  /**
   * Closes the conversation's tab in this window, and says whether it did:
   * located again at the moment of closing — a tab may have moved, or gone,
   * while the rows before it were being removed.
   */
  closeTab(sessionId: string): Promise<boolean>;
  /** Files the conversation under « recently closed ». */
  archive(s: Session): Promise<void>;
}

/**
 * Carries out what `temporaryToExpire` decided, and says which rows are
 * gone. An ended one is removed. An open one goes the way the trash sends it
 * once its tab is closed: filed under « recently closed », then removed —
 * and stays in the list, untouched, when its tab could not be closed.
 */
export async function expire(expiry: Expiry, deps: ExpireDeps): Promise<string[]> {
  const gone: string[] = [];
  for (const s of expiry.remove) {
    await deps.remove(s.id);
    gone.push(s.id);
  }
  for (const s of expiry.close) {
    if (!(await deps.closeTab(s.id))) continue;
    await deps.archive(s);
    await deps.remove(s.id);
    gone.push(s.id);
  }
  return gone;
}
