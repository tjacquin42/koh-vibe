import { storedTarget } from '../events/parse';
import type { AgentCall, SpoolEvent } from '../events/types';
import { copyableCommand, type SessionProcess } from './classify';

/** The agent a process belongs to, as a row shows it. */
export interface AgentMark {
  id: string;
  /** The kind of agent Claude Code resolved, e.g. `general-purpose`. */
  type: string;
}

/**
 * How long a claim survives without ever being closed.
 *
 * A subagent killed in the middle of a command sends no closing event, so its
 * claim would otherwise stay with the conversation and put an agent's mark on
 * an unrelated command that happens to match. Six hours is far longer than
 * any command anyone watches, and far shorter than a conversation left open
 * for a week.
 */
const CLAIM_TTL_MS = 6 * 60 * 60 * 1000;

/** How many a conversation remembers: far more than its subagents ever run at once. */
const MAX_CALLS = 16;

/**
 * The text both sides compare on.
 *
 * There is no identifier tying a hook event to a process — only the command
 * itself — so the two representations of it have to be reduced to the same
 * string. The hook side arrives as the spool stored it: whitespace folded,
 * cut at eighty characters. The process table reports the whole line, spaced
 * and wrapped its own way: it is put through the very function the spool
 * used, so that the two cannot be cut differently — they once were, and a
 * command over eighty characters never got its agent's mark.
 */
export const agentKey = storedTarget;

/**
 * The commands a conversation's subagents are running, once `ev` has been
 * applied — what the reducer keeps in `Session.agentCalls`, or `undefined`
 * when there is none left.
 *
 * Claude Code says which they are: a tool call made by a subagent carries
 * `agent_id` and `agent_type` in its hook payload, under the parent
 * conversation's session id, and a call made by the conversation itself
 * carries neither. Only `Bash` matters: it is the one tool that leaves a
 * process behind for the scan to find.
 *
 * `late`: the event arrived after later ones. A call that begins is then not
 * taken up — its end may already have gone by, and nothing would ever clear
 * it; a call that ends still clears.
 */
export function agentCallsAfter(calls: readonly AgentCall[] | undefined, ev: SpoolEvent, late: boolean): AgentCall[] | undefined {
  const target = ev.toolName === 'Bash' ? agentKey(ev.toolTarget ?? '') : '';
  const begins = ev.event === 'PreToolUse' && ev.agentId !== undefined && !late;
  const ends = ev.event === 'PostToolUse' || ev.event === 'PostToolUseFailure';
  if (target.length === 0 || (!begins && !ends)) return calls === undefined || calls.length === 0 ? undefined : [...calls];
  // Cleared whoever it belonged to: the command is over — done or failed —
  // and the next identical one may well be the conversation's own. Replaced
  // when it begins again: two agents running the exact same command are
  // indistinguishable by construction, and the last one wins.
  const kept = (calls ?? []).filter((c) => c.target !== target && ev.at - c.at <= CLAIM_TTL_MS);
  if (begins && ev.agentId !== undefined) kept.push({ target, id: ev.agentId, type: ev.agentType ?? '', at: ev.at });
  return kept.length === 0 ? undefined : kept.slice(-MAX_CALLS);
}

/** The agent a command of a conversation is running for, among the calls the conversation remembers. */
export function agentOf(calls: readonly AgentCall[] | undefined, command: string, now: number): AgentMark | undefined {
  const key = agentKey(command);
  const call = calls?.find((c) => c.target === key && now - c.at <= CLAIM_TTL_MS);
  return call === undefined ? undefined : { id: call.id, type: call.type };
}

/**
 * Attaches the agent behind each command to the processes it left running.
 *
 * The mark goes on the shell that ran the command AND on everything under it:
 * a server an agent started is the agent's doing as much as the shell above
 * it, and the server is the row a reader actually looks at.
 *
 * Returns the very map it was given when nothing matched. The view compares
 * what it renders to decide whether to redraw, and rebuilding an identical
 * structure on every tick would defeat that comparison before it is made.
 */
export function withAgents(
  processes: ReadonlyMap<string, SessionProcess[]>,
  // What each conversation remembers (`Session.agentCalls`): a command is
  // looked for among its own conversation's calls, never another's.
  callsOf: (sessionId: string) => readonly AgentCall[] | undefined,
  now: number,
): ReadonlyMap<string, SessionProcess[]> {
  const out = new Map<string, SessionProcess[]>();
  let marked = false;
  for (const [sessionId, procs] of processes) {
    const calls = callsOf(sessionId);
    const marks = new Map<number, AgentMark>();
    const next = procs.map((proc) => {
      // Inherited first: a child of a marked process belongs to the same agent,
      // whatever its own command says. The walk trusts the order
      // `descendantsOf` returns — a parent always precedes its children.
      const mark = marks.get(proc.ppid) ?? agentOf(calls, copyableCommand(proc.command), now);
      if (mark === undefined) return proc;
      marks.set(proc.pid, mark);
      marked = true;
      return { ...proc, agent: mark };
    });
    out.set(sessionId, next);
  }
  return marked ? out : processes;
}
