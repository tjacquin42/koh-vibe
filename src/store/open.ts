import type { Session } from '../events/types';

/**
 * How many ended conversations the list keeps. Beyond it the oldest ended
 * one goes (`capEndedSessions`); an open conversation is never touched by
 * this, nor a filed one — it is not even counted.
 *
 * Generous on purpose: quitting the editor ends every tab at once, and a
 * user who keeps twenty tabs open must find all twenty greyed out — not the
 * oldest gone — when the editor comes back.
 */
export const MAX_ENDED = 50;

/** Open: a process behind it — neither ended nor a tab nobody has woken. */
export function isOpen(s: Session): boolean {
  return s.endedAt === undefined && s.dormant !== true;
}

export function openSessions(all: ReadonlyMap<string, Session>): Map<string, Session> {
  return new Map([...all].filter(([, s]) => isOpen(s)));
}

/**
 * An ended conversation, open again: nothing is left of its end, and what it
 * had not been seen as yet comes back with it (19/11) — the end was its
 * editor quitting, not the user reading it. The one undoing of the reducer's
 * `end`, for whoever finds an ended row that is alive after all: a tab the
 * editor restored (claude/dormant.ts), a process still running
 * (claude/rescan.ts). A hook undoes it too, in the reducer, and sets the
 * status itself.
 */
export function resumed(s: Session): Session {
  const { endedAt: _over, endedStatus, ...rest } = s;
  // Read back from a file: only the two values `end` writes are taken.
  return { ...rest, status: endedStatus === 'waiting' || endedStatus === 'done_unseen' ? endedStatus : 'idle' };
}
