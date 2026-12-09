/**
 * How the machine is doing, for the meters above the processes (09/12): how
 * busy each core is, the memory and the swap in use, and what Claude Code's
 * conversations take of the processor and the memory — with everything they
 * started.
 *
 * Read when a view asks, never on a timer of its own: nothing is measured
 * while nobody looks. One reading is the cores' counters, the process table
 * the Processes tab already reads (processes.ts — one `ps` for both) and, on
 * macOS, a `vm_stat` and a `sysctl`.
 */
import { readFile } from 'node:fs/promises';
import * as os from 'node:os';
import { execText } from '../../../src/lib/exec';
import { shortLived } from '../../../src/lib/short-lived';
import { descendantsOf, type ProcRow, type ProcTable } from '../../../src/process/scan';
import type { MachineView } from '../shared/protocol';
import type { ProcessDeps } from './processes';

/** A core's counters since the machine started, in milliseconds. */
export interface CoreTimes {
  idle: number;
  total: number;
}

/** An amount in use out of a whole, in bytes. */
interface Amount {
  used: number;
  total: number;
}

export interface MachineDeps {
  now(): number;
  wait(ms: number): Promise<void>;
  cores(): CoreTimes[];
  /** The memory in use and, where the system says it, what it has pushed out to disk. Never rejects. */
  ram(): Promise<{ memory: Amount; swap?: Amount }>;
  /** The load average over a minute; `undefined` where the system keeps none. */
  load(): number | undefined;
  /** Every process of the machine — an empty table when they cannot be listed. Never rejects. */
  table(): Promise<ProcTable>;
  /** The pids of Claude Code's running sessions. Never rejects. */
  live(): Promise<readonly number[]>;
}

/** How long the first reading waits between its two looks at the cores. */
const SETTLE_MS = 300;
/** Unread for this long, a reading looks twice again: the tab was away, and one average over all that time would say nothing of now. */
const STALE_MS = 10_000;
/** How long a reading serves whoever else asks. */
const KEPT_MS = 1_000;

const clamp = (n: number): number => Math.min(1, Math.max(0, n));
/** Three decimals: a tenth of a percent is more than any meter shows. */
const round = (n: number): number => Math.round(n * 1_000) / 1_000;

/** How busy each core was between two readings, 0 to 1. */
export function coreUsage(prev: readonly CoreTimes[], next: readonly CoreTimes[]): number[] {
  return next.map((now, i) => {
    const before = prev[i];
    if (before === undefined) return 0;
    const total = now.total - before.total;
    if (total <= 0) return 0;
    return round(clamp(1 - (now.idle - before.idle) / total));
  });
}

/** A figure of a « name: 1234 unit » listing, as `vm_stat` and `/proc/meminfo` write them. */
function figure(out: string, name: string, unit: string): number | undefined {
  const m = new RegExp(`^${name}:\\s+(\\d+)${unit}`, 'm').exec(out)?.[1];
  return m === undefined ? undefined : Number.parseInt(m, 10);
}

/**
 * The memory in use from `vm_stat`, in bytes, as Activity Monitor counts its
 * « Memory Used »: what the apps hold (anonymous pages, less the purgeable
 * ones), what is wired, and what the compressor occupies. The files macOS
 * keeps in memory are not in it — they are given back at the first need, and
 * counting them shows every Mac full at all times (what `os.freemem()` does).
 */
export function parseVmStat(out: string): number | undefined {
  const page = /page size of (\d+) bytes/.exec(out)?.[1];
  const anonymous = figure(out, 'Anonymous pages', '\\.');
  const purgeable = figure(out, 'Pages purgeable', '\\.');
  const wired = figure(out, 'Pages wired down', '\\.');
  const compressor = figure(out, 'Pages occupied by compressor', '\\.');
  if (page === undefined || anonymous === undefined || purgeable === undefined || wired === undefined || compressor === undefined) return undefined;
  return (anonymous - purgeable + wired + compressor) * Number.parseInt(page, 10);
}

/**
 * Linux's `/proc/meminfo`, in bytes: the memory in use — what is not
 * available — and, where it is told, the swap: what is not free of it.
 */
export function parseMeminfo(out: string): { used: number; swap?: Amount } | undefined {
  const total = figure(out, 'MemTotal', ' kB');
  const available = figure(out, 'MemAvailable', ' kB');
  if (total === undefined || available === undefined) return undefined;
  const swapTotal = figure(out, 'SwapTotal', ' kB');
  const swapFree = figure(out, 'SwapFree', ' kB');
  return {
    used: (total - available) * 1024,
    ...(swapTotal === undefined || swapFree === undefined ? {} : { swap: { used: (swapTotal - swapFree) * 1024, total: swapTotal * 1024 } }),
  };
}

const UNIT: Record<string, number> = { K: 2 ** 10, M: 2 ** 20, G: 2 ** 30 };

/** The swap from macOS's `sysctl -n vm.swapusage` — « total = 2048.00M  used = 1023.25M  free = … » — in bytes. */
export function parseSwapUsage(out: string): Amount | undefined {
  const bytes = (name: string): number | undefined => {
    const m = new RegExp(`${name} = (\\d+(?:[.,]\\d+)?)([KMG])`).exec(out);
    return m === null ? undefined : Math.round(Number.parseFloat((m[1] ?? '').replace(',', '.')) * (UNIT[m[2] ?? ''] ?? 1));
  };
  const total = bytes('total');
  const used = bytes('used');
  return total === undefined || used === undefined ? undefined : { used, total };
}

/**
 * What the conversations take: each session's own process and everything
 * under it, counted once. The processor as a share of the whole machine
 * (`cores` of them), the memory in bytes — resident memory added up, which
 * counts twice what two processes share: an order of magnitude, not a bill.
 */
export function claudeShare(table: ProcTable, live: readonly number[], cores: number): { cpu: number; memory: number; processes: number } {
  // By pid: a session started under another is met twice, and counted once.
  const mine = new Map<number, ProcRow>();
  for (const pid of live) {
    const root = table.byPid.get(pid);
    if (root === undefined) continue;
    mine.set(pid, root);
    for (const under of descendantsOf(table, pid)) mine.set(under.pid, under);
  }
  let cpu = 0;
  let rss = 0;
  for (const row of mine.values()) {
    cpu += row.cpu;
    rss += row.rss;
  }
  return { cpu: round(clamp(cpu / 100 / Math.max(1, cores))), memory: rss * 1024, processes: mine.size };
}

export class Machine {
  private last: { at: number; cores: CoreTimes[] } | undefined;
  /** The machine now. Two who ask together, or one right after another, get the same reading. */
  readonly read: () => Promise<MachineView>;

  constructor(private readonly deps: MachineDeps) {
    this.read = shortLived(() => this.measure(), KEPT_MS, deps.now);
  }

  private async measure(): Promise<MachineView> {
    const { deps } = this;
    let from = this.last;
    // A processor is only busy between two looks: with none recent enough, look, wait a moment, look again.
    if (from === undefined || deps.now() - from.at > STALE_MS) {
      from = { at: deps.now(), cores: deps.cores() };
      await deps.wait(SETTLE_MS);
    }
    const [ram, table, live] = await Promise.all([deps.ram(), deps.table(), deps.live()]);
    const now = deps.cores();
    this.last = { at: deps.now(), cores: now };
    const cores = coreUsage(from.cores, now);
    const load = deps.load();
    return {
      cores,
      cpu: round(cores.reduce((sum, c) => sum + c, 0) / Math.max(1, cores.length)),
      memory: ram.memory,
      ...(ram.swap === undefined ? {} : { swap: ram.swap }),
      ...(load === undefined ? {} : { load: Math.round(load * 100) / 100 }),
      // Unlisted, the processes say nothing of anyone's share.
      ...(table.rows.length === 0 ? {} : { claude: claudeShare(table, live, cores.length) }),
    };
  }
}

/** A command's output, or nothing: a tool that is missing, slow or killed costs its figure, never the reading. */
async function said(file: string, args: readonly string[]): Promise<string | undefined> {
  const { ok, stdout } = await execText(file, args, { timeout: 2_000 });
  return ok ? stdout : undefined;
}

async function ramInUse(): Promise<{ used?: number; swap?: Amount }> {
  if (process.platform === 'darwin') {
    const [vm, swap] = await Promise.all([said('vm_stat', []), said('sysctl', ['-n', 'vm.swapusage'])]);
    const used = vm === undefined ? undefined : parseVmStat(vm);
    const kept = swap === undefined ? undefined : parseSwapUsage(swap);
    return { ...(used === undefined ? {} : { used }), ...(kept === undefined ? {} : { swap: kept }) };
  }
  if (process.platform === 'linux') return parseMeminfo(await readFile('/proc/meminfo', 'utf8').catch(() => '')) ?? {};
  return {};
}

/** The system itself. `processes`: the machine's process table and Claude Code's running sessions, as the Processes tab reads them. */
export function systemMachine(processes: Pick<ProcessDeps, 'table' | 'live'>): MachineDeps {
  return {
    now: () => Date.now(),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    cores: () => os.cpus().map(({ times }) => ({ idle: times.idle, total: times.user + times.nice + times.sys + times.idle + times.irq })),
    ram: async () => {
      const total = os.totalmem();
      const { used, swap } = await ramInUse();
      // What the system calls free, where nothing better is said.
      return { memory: { used: Math.min(total, Math.max(0, used ?? total - os.freemem())), total }, ...(swap === undefined ? {} : { swap }) };
    },
    // Windows keeps no load average: `os.loadavg()` answers zeros there.
    load: () => (process.platform === 'win32' ? undefined : os.loadavg()[0]),
    table: () => processes.table(),
    live: async () => [...(await processes.live()).values()].map((s) => s.pid),
  };
}
