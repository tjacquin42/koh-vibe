import type { Origin, Session } from '../events/types';
import type { LiveSession } from './registry';

/**
 * The kinds of conversation Claude Code lists in its registry while their
 * process runs (registry.ts): the ones an editor hosts and the headless
 * runs. A terminal session is not listed, so nothing is ever concluded from
 * its absence; the desktop app's have not been checked, and are left alone.
 */
const REGISTERED: ReadonlySet<Origin> = new Set<Origin>(['vscode', 'sdk']);

/**
 * How long a conversation must have been silent before its absence from the
 * registry counts. A process registers before its first hook, and its last
 * one — a `SessionEnd` on its way through the spool — is applied within
 * seconds: two minutes leaves both far behind.
 */
export const LOST_AFTER_MS = 2 * 60_000;

/**
 * The conversations whose process is gone and never said so: killed in the
 * middle of its work, or taken down with an editor that quit — no
 * `SessionEnd` ever came, and the row would say « working » for good.
 *
 * One is lost when it is of a kind that registers, has not ended, has been
 * silent for a while, and the registry — which lists other processes at this
 * very moment — does not list it. An EMPTY registry proves nothing: an older
 * Claude Code keeps none, and a future one may stop; nothing is concluded
 * then.
 *
 * What is done with them is the spool's business: each is told `Gone`, the
 * end its process could not send (store/reduce.ts).
 */
export function lostSessions(sessions: Iterable<Session>, live: ReadonlyMap<string, LiveSession>, now: number): Session[] {
  if (live.size === 0) return [];
  const out: Session[] = [];
  for (const s of sessions) {
    if (s.endedAt !== undefined || !REGISTERED.has(s.origin) || live.has(s.id)) continue;
    if (now - s.lastEventAt > LOST_AFTER_MS) out.push(s);
  }
  return out;
}

/**
 * How often the registry is asked whether every open conversation still has
 * a process. Not at every render: a conversation that lost its process a
 * minute ago and one that lost it two seconds ago read the same on a
 * dashboard, and the answer costs a directory listing each time.
 */
export const LOST_CHECK_MS = 60_000;

export interface LostCheckDeps {
  /** Claude Code's registry of running sessions (registry.ts). */
  live(): Promise<ReadonlyMap<string, LiveSession>>;
  /** Tells `Gone` for one conversation, through the spool. */
  tell(s: Session): Promise<void>;
  now(): number;
}

/**
 * Tells `Gone` to the conversations whose process is gone and never said so,
 * so that their row stops saying « working ». The drain applies it like the
 * `SessionEnd` they never sent, and the list is drawn again.
 *
 * Never fails: an unreadable registry, a spool that cannot be written —
 * nothing is concluded, and the next look finds them again.
 */
export class LostCheck {
  private lookedAt = 0;

  constructor(private readonly deps: LostCheckDeps) {}

  async look(sessions: Iterable<Session>): Promise<void> {
    const now = this.deps.now();
    if (now - this.lookedAt < LOST_CHECK_MS) return;
    this.lookedAt = now;
    try {
      const lost = lostSessions(sessions, await this.deps.live(), now);
      await Promise.all(lost.map((s) => this.deps.tell(s)));
    } catch {
      // Nothing is concluded.
    }
  }

  /** The next look is not paced: what no longer runs is told so now, not in a minute. */
  soon(): void {
    this.lookedAt = 0;
  }
}
