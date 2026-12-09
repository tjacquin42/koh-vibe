import { describe, expect, it } from 'vitest';
import { claudeShare, coreUsage, Machine, parseMeminfo, parseMeminfoSwap, parseSwapUsage, parseUsage, parseVmStat, type CoreTimes, type MachineDeps } from '../src/host/machine';

/** `vm_stat` as macOS writes it, on a 16 GB machine with 16 kB pages. */
const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                     8038.
Pages active:                                 192688.
Pages inactive:                               190155.
Pages speculative:                              1616.
Pages throttled:                                   0.
Pages wired down:                             190090.
Pages purgeable:                                1646.
"Translation faults":                      645286098.
File-backed pages:                            136126.
Anonymous pages:                              248333.
Pages stored in compressor:                   814932.
Pages occupied by compressor:                 424897.
Pageins:                                    51280468.
`;

describe('coreUsage: how busy each core was between two readings', () => {
  it('is the share of the time not spent idle', () => {
    const before: CoreTimes[] = [{ idle: 1_000, total: 2_000 }, { idle: 500, total: 2_000 }];
    const after: CoreTimes[] = [{ idle: 1_750, total: 3_000 }, { idle: 500, total: 3_000 }];
    expect(coreUsage(before, after)).toEqual([0.25, 1]);
  });

  it('says zero for a core no time passed on, and for one the first reading did not have', () => {
    expect(coreUsage([{ idle: 10, total: 20 }], [{ idle: 10, total: 20 }, { idle: 5, total: 9 }])).toEqual([0, 0]);
  });

  it('stays between none and all, whatever the counters do (a core put to sleep and woken counts anew)', () => {
    expect(coreUsage([{ idle: 900, total: 1_000 }], [{ idle: 100, total: 1_200 }])).toEqual([1]);
    expect(coreUsage([{ idle: 100, total: 1_000 }], [{ idle: 900, total: 1_200 }])).toEqual([0]);
  });
});

describe('parseVmStat: the memory in use, as Activity Monitor counts it', () => {
  it('adds what the apps hold, what is wired and what the compressor occupies — not the files kept in memory', () => {
    expect(parseVmStat(VM_STAT)).toBe((248_333 - 1_646 + 190_090 + 424_897) * 16_384);
  });

  it('says nothing of an output it does not recognise', () => {
    expect(parseVmStat('')).toBeUndefined();
    expect(parseVmStat('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 12.\n')).toBeUndefined();
  });
});

describe('parseMeminfo: the memory in use on Linux', () => {
  it('is what is not available, in bytes', () => {
    expect(parseMeminfo('MemTotal:       16000000 kB\nMemFree:         1000000 kB\nMemAvailable:    6000000 kB\n')).toBe(10_000_000 * 1024);
  });

  it('says nothing without both figures', () => {
    expect(parseMeminfo('MemTotal: 16000000 kB\n')).toBeUndefined();
  });
});

describe('the swap: what the memory has pushed out to disk', () => {
  const MB = 2 ** 20;

  it('parseSwapUsage: reads what macOS says of it, whatever the unit', () => {
    expect(parseSwapUsage('total = 2048.00M  used = 1023.25M  free = 1024.75M  (encrypted)')).toEqual({ used: 1023.25 * MB, total: 2048 * MB });
    expect(parseSwapUsage('total = 3.00G  used = 512.00M  free = 2560.00M')).toEqual({ used: 512 * MB, total: 3 * 1024 * MB });
    // None in use: macOS makes its swap as it needs it.
    expect(parseSwapUsage('total = 0.00M  used = 0.00M  free = 0.00M  (encrypted)')).toEqual({ used: 0, total: 0 });
    expect(parseSwapUsage('sysctl: unknown oid')).toBeUndefined();
  });

  it('parseMeminfoSwap: on Linux, what is not free of the swap', () => {
    expect(parseMeminfoSwap('MemTotal: 16000000 kB\nSwapTotal:       4000000 kB\nSwapFree:        3000000 kB\n')).toEqual({ used: 1_000_000 * 1024, total: 4_000_000 * 1024 });
    expect(parseMeminfoSwap('MemTotal: 16000000 kB\n')).toBeUndefined();
  });
});

describe('parseUsage: each process, its parent, its processor and its memory', () => {
  it('reads the four columns, a comma for the decimals too, and drops what does not parse', () => {
    expect(parseUsage('  10     1  12.5 2048\n  11    10   0,5  512\ngarbage\n\n')).toEqual([
      { pid: 10, ppid: 1, cpu: 12.5, rss: 2048 },
      { pid: 11, ppid: 10, cpu: 0.5, rss: 512 },
    ]);
  });
});

describe('claudeShare: what the conversations and all they started take', () => {
  const rows = [
    { pid: 10, ppid: 1, cpu: 40, rss: 1_000 },
    { pid: 11, ppid: 10, cpu: 10, rss: 500 },
    { pid: 12, ppid: 11, cpu: 30, rss: 250 },
    { pid: 20, ppid: 1, cpu: 20, rss: 100 },
    { pid: 30, ppid: 1, cpu: 400, rss: 9_000 },
  ];

  it('adds up each conversation with everything under it: processor as a share of the whole machine, memory in bytes', () => {
    // 40 + 10 + 30 + 20 = 100 % of one core, out of four.
    expect(claudeShare(rows, [10, 20], 4)).toEqual({ cpu: 0.25, memory: 1_850 * 1024, processes: 4 });
  });

  it('counts nothing for a conversation that has gone, nor a process twice', () => {
    expect(claudeShare(rows, [99], 4)).toEqual({ cpu: 0, memory: 0, processes: 0 });
    // 11 is under 10: listed again as a conversation of its own, it is still counted once.
    expect(claudeShare(rows, [10, 11], 4).processes).toBe(3);
  });

  it('never says more than the whole machine, and survives a table that loops', () => {
    expect(claudeShare([{ pid: 10, ppid: 1, cpu: 900, rss: 1 }], [10], 4).cpu).toBe(1);
    const loop = [
      { pid: 10, ppid: 11, cpu: 1, rss: 1 },
      { pid: 11, ppid: 10, cpu: 1, rss: 1 },
    ];
    expect(claudeShare(loop, [10], 1).processes).toBe(2);
  });
});

describe('Machine: one reading of the machine, for the meters above the processes', () => {
  /** A machine of two cores whose counters a test moves by hand, and a clock it moves too. */
  function machine(over: Partial<MachineDeps> = {}) {
    const state = { now: 1_000, cores: [{ idle: 0, total: 0 }, { idle: 0, total: 0 }] as CoreTimes[], waits: [] as number[], reads: 0 };
    /** Time passes: each core was busy for that share of it. */
    const pass = (ms: number, busy: [number, number]): void => {
      state.now += ms;
      state.cores = state.cores.map((c, i) => ({ idle: c.idle + ms * (1 - (busy[i] ?? 0)), total: c.total + ms }));
    };
    const deps: MachineDeps = {
      now: () => state.now,
      wait: async (ms) => {
        state.waits.push(ms);
        pass(ms, [0.5, 0.5]);
      },
      cores: () => {
        state.reads += 1;
        return state.cores;
      },
      memory: async () => ({ used: 8, total: 16 }),
      swap: async () => ({ used: 1, total: 2 }),
      load: () => 1.5,
      usage: async () => [{ pid: 10, ppid: 1, cpu: 100, rss: 2 }],
      live: async () => [10],
      ...over,
    };
    return { m: new Machine(deps), state, pass };
  }

  it('waits a moment for its first reading — a processor is only busy between two looks — then says everything', async () => {
    const { m, state } = machine();
    const v = await m.read();
    expect(state.waits).toHaveLength(1);
    expect(v).toEqual({ cores: [0.5, 0.5], cpu: 0.5, history: [0.5], memory: { used: 8, total: 16 }, swap: { used: 1, total: 2 }, load: 1.5, claude: { cpu: 0.5, memory: 2048, processes: 1 } });
  });

  it('measures from one reading to the next after that, without waiting, and keeps the last ones for the curve', async () => {
    const { m, state, pass } = machine();
    await m.read();
    pass(2_000, [1, 0]);
    const v = await m.read();
    expect(state.waits).toHaveLength(1);
    expect(v.cores).toEqual([1, 0]);
    expect(v.cpu).toBe(0.5);
    pass(2_000, [0.25, 0.25]);
    expect((await m.read()).history).toEqual([0.5, 0.5, 0.25]);
  });

  it('keeps sixty readings for the curve, no more', async () => {
    const { m, pass } = machine();
    for (let i = 0; i < 70; i += 1) {
      await m.read();
      pass(2_000, [0.1, 0.1]);
    }
    expect((await m.read()).history).toHaveLength(60);
  });

  it('starts the curve over after a long while unread: the tab was away, and a line across the gap would be made up', async () => {
    const { m, state, pass } = machine();
    await m.read();
    pass(2_000, [1, 1]);
    await m.read();
    pass(60_000, [0, 0]);
    const v = await m.read();
    expect(state.waits).toHaveLength(2);
    expect(v.history).toEqual([0.5]);
  });

  it('gives two who ask at once the same reading, and the one just made to who asks right after', async () => {
    const { m, state, pass } = machine();
    const [a, b] = await Promise.all([m.read(), m.read()]);
    expect(a).toBe(b);
    const reads = state.reads;
    pass(200, [1, 1]);
    expect(await m.read()).toBe(a);
    expect(state.reads).toBe(reads);
  });

  it('leaves out what the system does not say: no load, no swap, no share when the processes cannot be listed', async () => {
    const { m } = machine({ load: () => undefined, swap: async () => undefined, usage: async () => [] });
    const v = await m.read();
    expect(v).not.toHaveProperty('load');
    expect(v).not.toHaveProperty('swap');
    expect(v).not.toHaveProperty('claude');
  });
});
