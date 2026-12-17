import type { Session, SpoolEvent } from '../src/events/types';
import { reduce } from '../src/store/reduce';

/** A whole run of events folded into the sessions it leaves, the way a drain applies them one by one. */
export function reduceAll(events: readonly SpoolEvent[]): Map<string, Session> {
  const out = new Map<string, Session>();
  for (const ev of events) {
    const next = reduce(out.get(ev.sessionId), ev);
    if (next === undefined) out.delete(ev.sessionId);
    else out.set(ev.sessionId, next);
  }
  return out;
}
