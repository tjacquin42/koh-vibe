import { readLiveSessions, type LiveSession } from '../claude/registry';
import type { AgentCall } from '../events/types';
import { withAgents } from './agents';
import type { SessionProcess } from './classify';
import { findOrphans, reattachDetached, rememberingReader, subtreeOf, type Orphan } from './orphans';
import { snapshot, tableOf, type ProcTable } from './scan';
import { processesBySession } from './sessions';

/** Where a watch reads from: the machine's processes, Claude Code's registry, and what works under a folder. */
export interface ProcessReaders {
  table(): Promise<ProcTable>;
  live(): Promise<ReadonlyMap<string, LiveSession>>;
  orphans(table: ProcTable, roots: readonly string[]): Promise<Orphan[]>;
}

/** The system itself. */
export function systemReaders(registryDir: string): ProcessReaders {
  // One memory per watch: what `lsof` said about a process is kept from one scan to the next.
  const files = rememberingReader();
  return {
    table: () => snapshot(),
    live: () => readLiveSessions(registryDir),
    orphans: (table, roots) => findOrphans(table, roots, undefined, files),
  };
}

/**
 * What a scan is for: `none` when no view shows the processes, `sessions`
 * for what each conversation runs, `all` for the Processes view, which also
 * lists what no conversation carries any more.
 */
export type ScanNeed = 'none' | 'sessions' | 'all';

export interface ScanContext {
  /**
   * Where a lost process has to be working to be claimed: the folders this
   * window has open, and the working directory of every conversation on the
   * list. Never a hard-coded root — with none at all nothing is listed,
   * rather than the three hundred daemons of a running system.
   */
  roots: readonly string[];
  /** What each conversation remembers of the commands its subagents run (`Session.agentCalls`). */
  callsOf(sessionId: string): readonly AgentCall[] | undefined;
  now: number;
}

/** A process, with the list it sits in — which says what goes with it. */
export interface Located {
  proc: SessionProcess;
  among: SessionProcess[];
}

/**
 * What the conversations are running, as last looked at.
 *
 * Kept between two looks for the commands of a row: they act on a click, and
 * must act on what the row showed — not launch a scan of their own, nor take
 * a pid that has since been handed to another process for the one the user
 * agreed to stop.
 */
export class ProcessWatch {
  private processes: ReadonlyMap<string, SessionProcess[]> = new Map();
  // Kept for the one thing the per-session map cannot answer: the descendants
  // of an orphan, which belong to no session by definition.
  private table: ProcTable = tableOf([]);
  private adrift: readonly Orphan[] = [];

  constructor(private readonly read: ProcessReaders) {}

  /**
   * Looks at the system — or at nothing at all while no view shows the
   * processes: a `ps` of the machine costs some 40 ms, and this runs at every
   * render for as long as the editor is open.
   */
  async scan(need: ScanNeed, context: ScanContext): Promise<ReadonlyMap<string, SessionProcess[]>> {
    if (need === 'none') {
      this.processes = new Map();
      this.table = tableOf([]);
      this.adrift = [];
      return this.processes;
    }
    // Two readings that owe each other nothing: the machine's processes and Claude Code's registry.
    const [table, live] = await Promise.all([this.read.table(), this.read.live()]);
    this.table = table;
    const carried = withAgents(processesBySession(this.table, live), context.callsOf, context.now);
    // The orphan hunt costs a second reading — one `lsof` over a handful of
    // candidates — and only the Processes view shows its result.
    const lost = need === 'all' ? await this.read.orphans(this.table, context.roots) : [];
    // What a running conversation detached goes back under it; the rest is
    // what the « No session » list is for (process/orphans.ts).
    const claimed = reattachDetached(carried, lost, (id) => live.has(id));
    this.processes = claimed.processes;
    this.adrift = claimed.adrift;
    return this.processes;
  }

  /** The processes no conversation carries, from the last look. */
  get orphans(): readonly Orphan[] {
    return this.adrift;
  }

  /**
   * The process a conversation's row stands for. `undefined` for one that has
   * since exited: the look is a moment old and the click comes later, which
   * is the ordinary race, not an error to report.
   */
  ofSession(sessionId: string, pid: number): Located | undefined {
    const among = this.processes.get(sessionId) ?? [];
    const proc = among.find((p) => p.pid === pid);
    return proc === undefined ? undefined : { proc, among };
  }

  /**
   * The same, for a process no conversation carries. Its subtree is built
   * here rather than looked up: no list holds it and its children.
   */
  ofOrphan(pid: number): Located | undefined {
    const among = subtreeOf(this.table, pid);
    const proc = among.find((p) => p.pid === pid);
    return proc === undefined ? undefined : { proc, among };
  }
}
