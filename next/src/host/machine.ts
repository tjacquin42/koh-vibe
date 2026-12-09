/**
 * How the machine is doing, for the meters above the processes (09/12): how
 * busy each core is, the memory in use, and what Claude Code's conversations
 * take of both — with everything they started.
 *
 * Read when a view asks, never on a timer of its own: nothing is measured
 * while nobody looks. One reading costs a listing of the processes (`ps`,
 * four numeric columns) and, on macOS, a `vm_stat` and a `sysctl` for the
 * swap.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import * as os from 'node:os';
import { readLiveSessions } from '../../../src/claude/registry';
import type { MachineView } from '../shared/protocol';

/** A core's counters since the machine started, in milliseconds. */
export interface CoreTimes {
  idle: number;
  total: number;
}

/** One process: its parent, its processor — percent of one core, as `ps` says it — and its resident memory in kilobytes. */
export interface UsageRow {
  pid: number;
  ppid: number;
  cpu: number;
  rss: number;
}

export interface MachineDeps {
  now(): number;
  wait(ms: number): Promise<void>;
  cores(): CoreTimes[];
  /** In bytes. Never rejects. */
  memory(): Promise<{ used: number; total: number }>;
  /** What the memory has pushed out to disk, in bytes; `undefined` where the system does not say. Never rejects. */
  swap(): Promise<{ used: number; total: number } | undefined>;
  /** The load average over a minute; `undefined` where the system keeps none. */
  load(): number | undefined;
  /** Every process of the machine — none when they cannot be listed. Never rejects. */
  usage(): Promise<UsageRow[]>;
  /** The pids of Claude Code's running sessions. Never rejects. */
  live(): Promise<readonly number[]>;
}

/** How many readings the curve keeps: two minutes of them. */
const HISTORY = 60;
/** How long the first reading waits between its two looks at the cores. */
const SETTLE_MS = 300;
/** Unread for this long, the curve starts over: the tab was away. */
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

/**
 * The memory in use from `vm_stat`, in bytes, as Activity Monitor counts its
 * « Memory Used »: what the apps hold (anonymous pages, less the purgeable
 * ones), what is wired, and what the compressor occupies. The files macOS
 * keeps in memory are not in it — they are given back at the first need, and
 * counting them shows every Mac full at all times (what `os.freemem()` does).
 */
export function parseVmStat(out: string): number | undefined {
  const page = /page size of (\d+) bytes/.exec(out)?.[1];
  const pages = (name: string): number | undefined => {
    const m = new RegExp(`^${name}:\\s+(\\d+)\\.`, 'm').exec(out)?.[1];
    return m === undefined ? undefined : Number.parseInt(m, 10);
  };
  const anonymous = pages('Anonymous pages');
  const purgeable = pages('Pages purgeable');
  const wired = pages('Pages wired down');
  const compressor = pages('Pages occupied by compressor');
  if (page === undefined || anonymous === undefined || purgeable === undefined || wired === undefined || compressor === undefined) return undefined;
  return (anonymous - purgeable + wired + compressor) * Number.parseInt(page, 10);
}

/** The memory in use from Linux's `/proc/meminfo`, in bytes: what is not available. */
export function parseMeminfo(out: string): number | undefined {
  const kb = (name: string): number | undefined => {
    const m = new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(out)?.[1];
    return m === undefined ? undefined : Number.parseInt(m, 10);
  };
  const total = kb('MemTotal');
  const available = kb('MemAvailable');
  return total === undefined || available === undefined ? undefined : (total - available) * 1024;
}

const UNIT: Record<string, number> = { K: 2 ** 10, M: 2 ** 20, G: 2 ** 30 };

/** The swap from macOS's `sysctl -n vm.swapusage` — « total = 2048.00M  used = 1023.25M  free = … » — in bytes. */
export function parseSwapUsage(out: string): { used: number; total: number } | undefined {
  const bytes = (name: string): number | undefined => {
    const m = new RegExp(`${name} = (\\d+(?:[.,]\\d+)?)([KMG])`).exec(out);
    return m === null ? undefined : Math.round(Number.parseFloat((m[1] ?? '').replace(',', '.')) * (UNIT[m[2] ?? ''] ?? 1));
  };
  const total = bytes('total');
  const used = bytes('used');
  return total === undefined || used === undefined ? undefined : { used, total };
}

/** The swap from Linux's `/proc/meminfo`, in bytes: what is not free of it. */
export function parseMeminfoSwap(out: string): { used: number; total: number } | undefined {
  const kb = (name: string): number | undefined => {
    const m = new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(out)?.[1];
    return m === undefined ? undefined : Number.parseInt(m, 10);
  };
  const total = kb('SwapTotal');
  const free = kb('SwapFree');
  return total === undefined || free === undefined ? undefined : { used: (total - free) * 1024, total: total * 1024 };
}

/** `ps -axo pid=,ppid=,pcpu=,rss=` into rows; a line that does not parse is dropped. */
export function parseUsage(out: string): UsageRow[] {
  const rows: UsageRow[] = [];
  for (const line of out.split('\n')) {
    // The decimals come with a comma under some locales.
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s+(\d+)\s*$/.exec(line);
    if (m === null) continue;
    rows.push({ pid: Number.parseInt(m[1] ?? '', 10), ppid: Number.parseInt(m[2] ?? '', 10), cpu: Number.parseFloat((m[3] ?? '').replace(',', '.')), rss: Number.parseInt(m[4] ?? '', 10) });
  }
  return rows;
}

/**
 * What the conversations take: each session's own process and everything
 * under it, counted once. The processor as a share of the whole machine
 * (`cores` of them), the memory in bytes — resident memory added up, which
 * counts twice what two processes share: an order of magnitude, not a bill.
 */
export function claudeShare(rows: readonly UsageRow[], live: readonly number[], cores: number): { cpu: number; memory: number; processes: number } {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const children = new Map<number, UsageRow[]>();
  for (const r of rows) children.set(r.ppid, [...(children.get(r.ppid) ?? []), r]);
  // Each pid once: a table read while processes come and go can loop.
  const seen = new Set<number>();
  let cpu = 0;
  let rss = 0;
  const walk = (row: UsageRow): void => {
    if (seen.has(row.pid)) return;
    seen.add(row.pid);
    cpu += row.cpu;
    rss += row.rss;
    for (const kid of children.get(row.pid) ?? []) walk(kid);
  };
  for (const pid of live) {
    const root = byPid.get(pid);
    if (root !== undefined) walk(root);
  }
  return { cpu: round(clamp(cpu / 100 / Math.max(1, cores))), memory: rss * 1024, processes: seen.size };
}

export class Machine {
  private last: { at: number; cores: CoreTimes[] } | undefined;
  private history: number[] = [];
  private reading: Promise<MachineView> | undefined;
  private latest: { at: number; view: MachineView } | undefined;

  constructor(private readonly deps: MachineDeps) {}

  /** The machine now. Two who ask together, or one right after another, get the same reading. */
  read(): Promise<MachineView> {
    if (this.reading !== undefined) return this.reading;
    if (this.latest !== undefined && this.deps.now() - this.latest.at < KEPT_MS) return Promise.resolve(this.latest.view);
    this.reading = this.measure().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  private async measure(): Promise<MachineView> {
    const { deps } = this;
    let from = this.last;
    // A processor is only busy between two looks: with none recent enough, look, wait a moment, look again.
    if (from === undefined || deps.now() - from.at > STALE_MS) {
      this.history = [];
      from = { at: deps.now(), cores: deps.cores() };
      await deps.wait(SETTLE_MS);
    }
    const [memory, swap, rows, live] = await Promise.all([deps.memory(), deps.swap(), deps.usage(), deps.live()]);
    const now = deps.cores();
    this.last = { at: deps.now(), cores: now };
    const cores = coreUsage(from.cores, now);
    const cpu = round(cores.reduce((sum, c) => sum + c, 0) / Math.max(1, cores.length));
    this.history = [...this.history, cpu].slice(-HISTORY);
    const load = deps.load();
    const view: MachineView = {
      cores,
      cpu,
      history: this.history,
      memory,
      ...(swap === undefined ? {} : { swap }),
      ...(load === undefined ? {} : { load: Math.round(load * 100) / 100 }),
      // Unlisted, the processes say nothing of anyone's share.
      ...(rows.length === 0 ? {} : { claude: claudeShare(rows, live, cores.length) }),
    };
    this.latest = { at: deps.now(), view };
    return view;
  }
}

/** A command's output, or nothing: a tool that is missing, slow or killed costs its figure, never the reading. */
function run(file: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(file, [...args], { timeout: 2_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err === null ? stdout : undefined));
  });
}

async function memoryInUse(): Promise<number> {
  let used: number | undefined;
  if (process.platform === 'darwin') {
    const out = await run('vm_stat', []);
    used = out === undefined ? undefined : parseVmStat(out);
  } else if (process.platform === 'linux') {
    used = parseMeminfo(await readFile('/proc/meminfo', 'utf8').catch(() => ''));
  }
  // What the system calls free, where nothing better is said.
  return used ?? os.totalmem() - os.freemem();
}

/** The system itself. `registryDir`: where Claude Code lists its running sessions. */
export function systemMachine(registryDir: string): MachineDeps {
  return {
    now: () => Date.now(),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    cores: () =>
      os.cpus().map(({ times }) => ({ idle: times.idle, total: times.user + times.nice + times.sys + times.idle + times.irq })),
    memory: async () => {
      const total = os.totalmem();
      return { used: Math.min(total, Math.max(0, await memoryInUse())), total };
    },
    swap: async () => {
      if (process.platform === 'darwin') {
        const out = await run('sysctl', ['-n', 'vm.swapusage']);
        return out === undefined ? undefined : parseSwapUsage(out);
      }
      if (process.platform === 'linux') return parseMeminfoSwap(await readFile('/proc/meminfo', 'utf8').catch(() => ''));
      return undefined;
    },
    // Windows keeps no load average: `os.loadavg()` answers zeros there.
    load: () => (process.platform === 'win32' ? undefined : os.loadavg()[0]),
    usage: async () => parseUsage((await run('ps', ['-axo', 'pid=,ppid=,pcpu=,rss='])) ?? ''),
    live: async () => [...(await readLiveSessions(registryDir).catch(() => new Map<string, { pid: number }>())).values()].map((s) => s.pid),
  };
}
