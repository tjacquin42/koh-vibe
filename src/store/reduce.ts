import { originOf } from '../events/origin';
import { blankSession } from './blank';
import { HOOK_EVENTS, type EventName, type HookEvent, type Session, type SpoolEvent, type Status } from '../events/types';
import { agentCallsAfter } from '../process/agents';

/** Only a Claude Code hook event describes a session that exists: one of
 * our local events (`Ack`) reacts to a session already seen, and must
 * never spawn a new one out of thin air. */
function isHookEvent(event: EventName): event is HookEvent {
  return (HOOK_EVENTS as readonly string[]).includes(event);
}

function create(ev: SpoolEvent): Session {
  return blankSession(ev.sessionId, ev.cwd, originOf(ev.entrypoint, ev.termProgram), ev.at);
}

/**
 * The notifications that ask the user for something. The others ask nothing:
 * `idle_prompt` is Claude Code's reminder, a minute after a turn, that the
 * prompt sits idle — the conversation finished, it does not wait — and
 * `auth_success` is a sign-in that went through.
 */
const ASKING_NOTIFICATIONS: ReadonlySet<string> = new Set(['permission_prompt', 'elicitation_dialog']);

/**
 * The conversation is over — its tab closed, its process gone: nothing is in
 * flight any more, and nothing is waiting. The row stays, greyed, in its
 * folder. What was not seen yet outlives the end: an editor that quits ends
 * every conversation at once (19/11).
 */
function end(next: Session, base: Session, at: number): void {
  if (base.status === 'waiting' || base.status === 'done_unseen') next.endedStatus = base.status;
  setStatus(next, 'idle', at);
  next.endedAt = at;
  delete next.inFlightSince;
  delete next.currentAction;
  delete next.pendingPermission;
  delete next.agentCalls;
}

/**
 * The status a hook of the conversation sets, dated (`Session.statusAt`): an
 * interruption read from the transcript is weighed against this date, not
 * against events that say nothing of the status.
 */
function setStatus(next: Session, status: Status, at: number): void {
  next.status = status;
  next.statusAt = at;
}

/**
 * A pure function. Two VSCode windows replaying the same events end up at
 * the same state — that is what makes convergence possible without a lock.
 *
 * Returns `undefined` when the session must disappear — an event with no
 * prior session, or a hidden one found gone. A conversation that ends stays,
 * marked `endedAt`, until the user removes it.
 */
export function reduce(prev: Session | undefined, ev: SpoolEvent): Session | undefined {
  if (prev === undefined && (ev.event === 'SessionEnd' || !isHookEvent(ev.event))) return undefined;

  const base = prev ?? create(ev);

  // The spool does not order: an event can arrive after a more recent one.
  // We accept its cumulative effects, never its status transitions.
  const late = ev.at < base.lastEventAt;
  const next: Session = { ...base, lastEventAt: Math.max(base.lastEventAt, ev.at) };
  if (ev.transcriptPath !== undefined) next.transcriptPath = ev.transcriptPath;
  // A hook is the conversation living: whatever the user removed it for is
  // over, and so is its end — a resumed conversation starts with a hook.
  // `Ack` is our own event, and says nothing about the conversation. A LATE
  // hook says nothing either: it happened before the end it would undo, and
  // must not bring back a conversation another window has since seen end.
  if (isHookEvent(ev.event) && !late) {
    delete next.hidden;
    delete next.endedAt;
    delete next.endedStatus;
    delete next.markedUnread;
  }

  // Which commands its subagents run (process/agents.ts): before the
  // statuses, so that an end, below, clears them with everything else in flight.
  const calls = agentCallsAfter(base.agentCalls, ev, late);
  if (calls === undefined) delete next.agentCalls;
  else next.agentCalls = calls;

  switch (ev.event) {
    case 'SessionEnd':
      // Unless the end is stale: a twin of this conversation in another editor
      // has spoken since, and it is that twin's process the row now stands for.
      if (!late) end(next, base, ev.at);
      break;
    case 'Gone':
      // Found without a process (claude/lost.ts), and dated when it last
      // spoke: anything it has said since makes the finding late, and one
      // that ended meanwhile has already been told.
      if (late || base.endedAt !== undefined) break;
      // Taken off the list while it ran: its file was only kept so that a
      // rescan would not bring the row back, and nothing runs any more.
      if (base.hidden === true) return undefined;
      end(next, base, ev.at);
      break;
    case 'SessionStart':
      next.startedAt = base.startedAt ?? ev.at;
      break;
    case 'UserPromptSubmit':
      if (!late) {
        setStatus(next, 'running', ev.at);
        delete next.pendingPermission;
      }
      break;
    case 'PreToolUse':
      if (!late) {
        setStatus(next, 'running', ev.at);
        next.inFlightSince = ev.at;
        // English fallback, not a localised one: this value is WRITTEN into the
        // shared state file, which every window of every language reads —
        // baking a translation into it would show one user's language to
        // another. English is the project's neutral default (CLAUDE.md).
        next.currentAction = { tool: ev.toolName ?? 'tool', target: ev.toolTarget };
        delete next.pendingPermission;
      }
      break;
    case 'PostToolUse':
      next.toolCount = base.toolCount + 1;
      if (!late) {
        delete next.inFlightSince;
        delete next.currentAction;
        // The tool it waited on has run: the question is answered, the
        // permission given (15/11). Without this, the row and its « For you »
        // card kept waiting until Claude's next tool, or the end of its turn.
        // Only that tool: another one finishing alongside answers nothing.
        if (base.status === 'waiting' && (base.pendingPermission === undefined || base.pendingPermission.tool === ev.toolName)) {
          setStatus(next, 'running', ev.at);
          delete next.pendingPermission;
        }
      }
      break;
    case 'PostToolUseFailure':
      next.toolCount = base.toolCount + 1;
      if (!late) {
        delete next.inFlightSince;
        delete next.currentAction;
        if (ev.interrupted === true) {
          // Stopped by the user — a question closed with its ×, Escape (21/11):
          // the turn is over, under their eyes. At rest, and seen: no Stop
          // comes after an interruption to say so.
          setStatus(next, 'idle', ev.at);
          delete next.pendingPermission;
        } else if (base.status === 'waiting' && (base.pendingPermission === undefined || base.pendingPermission.tool === ev.toolName)) {
          // Failed on its own — a permission refused among others: Claude goes on.
          setStatus(next, 'running', ev.at);
          delete next.pendingPermission;
        }
      }
      break;
    case 'PermissionRequest':
      if (!late) {
        setStatus(next, 'waiting', ev.at);
        next.pendingPermission = {
          // Same rule as `currentAction.tool` above: shared state, English fallback.
          tool: ev.toolName ?? 'tool',
          summary: ev.toolTarget ?? ev.message ?? '',
        };
      }
      break;
    case 'Notification':
      // Only one that asks for something. A version that names no kind sent
      // none but those.
      if (!late && (ev.notification === undefined || ASKING_NOTIFICATIONS.has(ev.notification))) setStatus(next, 'waiting', ev.at);
      break;
    case 'Stop':
      if (!late) {
        setStatus(next, 'done_unseen', ev.at);
        delete next.inFlightSince;
        delete next.currentAction;
      }
      break;
    case 'Ack':
      if (!late && base.status === 'done_unseen') next.status = 'idle';
      if (!late) {
        delete next.endedStatus;
        delete next.markedUnread;
      }
      break;
    case 'Unread':
      // Shown unread again, on demand (19/11) — only what is at rest: one
      // that works or waits is not « read » to begin with. Ended, the mark
      // waits for its tab to come back with the editor.
      if (late || base.status !== 'idle') break;
      if (base.endedAt === undefined) next.status = 'done_unseen';
      else next.endedStatus = 'done_unseen';
      // By hand, not by the conversation: no sound for it (sound/model.ts).
      next.markedUnread = true;
      break;
    default: {
      // Exhaustiveness guard: a future member of `EventName` not handled
      // here becomes a compile error rather than a silent gap.
      const exhaustive: never = ev.event;
      throw new Error(`event the reducer does not handle: ${String(exhaustive)}`);
    }
  }

  return next;
}
