/**
 * What the live conversations are running: one `ps` and Claude Code's
 * registry of running sessions. Nothing here signals anything — stopping a
 * process is an action (actions.ts), which finds its target again with
 * `locateProcess` at the moment of the click.
 *
 * Only what a conversation runs (15/11): the processes of no conversation —
 * servers left behind, which the classic interface looks for with an `lsof` —
 * are not listed, so they are neither scanned for nor found again.
 *
 * What a subagent started is marked as such, from what each conversation
 * remembers of the commands its subagents run (`Session.agentCalls`).
 */
import { readLiveSessions, type LiveSession } from '../../../src/claude/registry';
import type { AgentCall } from '../../../src/events/types';
import { shortLived } from '../../../src/lib/short-lived';
import { withAgents } from '../../../src/process/agents';
import type { SessionProcess } from '../../../src/process/classify';
import { snapshot, type ProcTable } from '../../../src/process/scan';
import { processesBySession } from '../../../src/process/sessions';
import type { ProcessView, ProcessesView } from '../shared/protocol';

export interface ProcessDeps {
  /** The machine's processes. `fresh`: read now, for whoever is about to act on one. */
  table(fresh?: boolean): Promise<ProcTable>;
  live(): Promise<ReadonlyMap<string, LiveSession>>;
}

/**
 * How long a `ps` of the machine serves. A view that shows the processes is
 * built again at each change of the state — several times a second while
 * conversations work — and each build asked the system again for a table
 * that moves far slower than that.
 */
const TABLE_KEPT_MS = 1_500;

export function systemProcessDeps(registryDir: string): ProcessDeps {
  return {
    table: shortLived(() => snapshot(), TABLE_KEPT_MS),
    live: () => readLiveSessions(registryDir),
  };
}

/** What a conversation remembers of the commands its subagents run, by session. */
export type AgentCallsOf = (sessionId: string) => readonly AgentCall[] | undefined;

function toProcessView(p: SessionProcess): ProcessView {
  const v: ProcessView = { pid: p.pid, label: p.label, kind: p.kind, elapsed: p.elapsed, rss: p.rss, depth: p.depth };
  if (p.agent !== undefined) v.agent = p.agent.type;
  return v;
}

export async function scanProcesses(deps: ProcessDeps, now: number, callsOf: AgentCallsOf = () => undefined): Promise<ProcessesView> {
  const [table, live] = await Promise.all([deps.table(), deps.live()]);
  const bySession = withAgents(processesBySession(table, live), callsOf, now);
  return {
    bySession: Object.fromEntries([...bySession].map(([id, procs]) => [id, procs.map(toProcessView)])),
  };
}

export interface Located {
  proc: SessionProcess;
  /** The conversation's list it sits in, which says what dies with it. */
  among: SessionProcess[];
}

/**
 * The process `pid`, read again now rather than taken from the row: a row is
 * seconds old, and a pid freed in the meantime can be handed to an unrelated
 * process. Only a process this extension lists is found — one of a live
 * conversation's — never any pid at all.
 */
export async function locateProcess(deps: ProcessDeps, pid: number): Promise<Located | undefined> {
  const [table, live] = await Promise.all([deps.table(true), deps.live()]);
  for (const among of processesBySession(table, live).values()) {
    const proc = among.find((p) => p.pid === pid);
    if (proc !== undefined) return { proc, among };
  }
  return undefined;
}
