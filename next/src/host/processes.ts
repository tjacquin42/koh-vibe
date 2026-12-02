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
 * What a subagent started is marked as such. Only the engine can tell: the
 * hook event that carried the agent is gone once drained, and it is the
 * engine that drained it.
 */
import { readLiveSessions, type LiveSession } from '../../../src/claude/registry';
import { withAgents, type AgentMarks } from '../../../src/process/agents';
import type { SessionProcess } from '../../../src/process/classify';
import { snapshot, type ProcTable } from '../../../src/process/scan';
import { processesBySession } from '../../../src/process/sessions';
import type { ProcessView, ProcessesView } from '../shared/protocol';

export interface ProcessDeps {
  table(): Promise<ProcTable>;
  live(): Promise<ReadonlyMap<string, LiveSession>>;
  /** The engine's knowledge of which command a subagent runs; nothing until the engine has started. */
  agents?(): AgentMarks | undefined;
}

export function systemProcessDeps(registryDir: string, agents: () => AgentMarks | undefined): ProcessDeps {
  return {
    table: () => snapshot(),
    live: () => readLiveSessions(registryDir),
    agents,
  };
}

export function toProcessView(p: SessionProcess): ProcessView {
  const v: ProcessView = { pid: p.pid, label: p.label, kind: p.kind, elapsed: p.elapsed, rss: p.rss, depth: p.depth };
  if (p.agent !== undefined) v.agent = p.agent.type;
  return v;
}

export async function scanProcesses(deps: ProcessDeps, now: number): Promise<ProcessesView> {
  const [table, live] = await Promise.all([deps.table(), deps.live()]);
  const agents = deps.agents?.();
  const bySession = processesBySession(table, live);
  return {
    at: now,
    bySession: Object.fromEntries([...(agents === undefined ? bySession : withAgents(bySession, agents))].map(([id, procs]) => [id, procs.map(toProcessView)])),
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
  const [table, live] = await Promise.all([deps.table(), deps.live()]);
  for (const among of processesBySession(table, live).values()) {
    const proc = among.find((p) => p.pid === pid);
    if (proc !== undefined) return { proc, among };
  }
  return undefined;
}
