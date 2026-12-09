import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MachineLook } from '../../src/shared/actions';
import type { HostMessage, MachineView, ViewMessage } from '../../src/shared/protocol';
import type { Bridge } from '../src/bridge';
import { Bar } from '../src/components/atoms/Bar';
import { loadTone, Ring, RING_LENGTH } from '../src/components/atoms/Ring';
import { MachineStrip } from '../src/components/organisms/MachineStrip';
import { formatGb } from '../src/format';
import { MACHINE_EVERY_MS } from '../src/hooks/useMachine';
import { translator } from '../src/i18n';
import { Mounted, textOf, type HostNode } from './mini';
import { testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const GB = 2 ** 30;
const READING: MachineView = {
  cores: [0.9, 0.7, 0.2, 0.04],
  cpu: 0.46,
  memory: { used: 12.94 * GB, total: 16 * GB },
  load: 4.27,
  swap: { used: 1.04 * GB, total: 2 * GB },
  claude: { cpu: 0.061, memory: 2.1 * GB, processes: 14 },
};

/** A host that listens: what the view asked it, and a way to answer. */
function host() {
  const asked: ViewMessage[] = [];
  let hear: ((m: HostMessage) => void) | undefined;
  const bridge: Bridge = {
    inEditor: true,
    post: (m) => void asked.push(m),
    listen: (fn) => {
      hear = fn;
      return () => (hear = undefined);
    },
    load: () => undefined,
    save: () => undefined,
  };
  return { bridge, asked, say: (machine: MachineView): void => hear?.({ type: 'machine', machine }), heard: () => hear !== undefined };
}

/** The meters drawn against a host, in French or English. */
function strip(language = 'en', look?: MachineLook) {
  vi.useFakeTimers();
  const h = host();
  let bridge = h.bridge;
  const snapshot = { ...testCtx().snapshot, ...(look === undefined ? {} : { machineLook: look }) };
  const m = new Mounted(() => <MachineStrip ctx={testCtx({ bridge, language, snapshot })} />, { effects: true });
  return { ...h, m, t: translator(language), swap: (next: Bridge): void => void ((bridge = next), m.render()) };
}
const classed = (m: Mounted, name: string): HostNode[] => m.all((n) => String(n.props['className'] ?? '').split(' ').includes(name));

/** The parts of a bar, as drawn: what each is and how wide. */
const toneOf = (n: HostNode): string => String(n.props['className']).split(' ').find((c) => c.startsWith('tone-'))?.slice(5) ?? '';
const parts = (bar: HostNode): [string, unknown][] => bar.kids.filter((k): k is HostNode => typeof k !== 'string').map((k) => [toneOf(k), (k.props['style'] as Record<string, string>)['width']]);
const meter = (m: Mounted, label: string): HostNode => m.find((n) => n.props['role'] === 'meter' && n.props['aria-label'] === label);

describe('MachineStrip: how the machine is doing, above the processes — htop’s header, drawn', () => {
  it('asks the host as soon as it shows, then every two seconds', () => {
    const { asked } = strip();
    expect(asked).toEqual([{ type: 'machine' }]);
    vi.advanceTimersByTime(MACHINE_EVERY_MS * 2);
    expect(asked).toHaveLength(3);
  });

  it('asks nothing while its page is out of sight', () => {
    vi.stubGlobal('document', { hidden: true });
    const { asked } = strip();
    vi.advanceTimersByTime(MACHINE_EVERY_MS * 3);
    expect(asked).toEqual([]);
  });

  it('stops asking, and listening, once it is gone', () => {
    const { asked, heard, swap } = strip();
    // Drawn against another host: the first one is let go of, as when the tab is left.
    swap(host().bridge);
    expect(heard()).toBe(false);
    const before = asked.length;
    vi.advanceTimersByTime(MACHINE_EVERY_MS * 3);
    expect(asked).toHaveLength(before);
  });

  it('keeps its place before the first reading — a line per core of this machine, the memory’s — with nothing made up', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
    const { m, t } = strip();
    expect(classed(m, 'mcore')).toHaveLength(4);
    expect(m.text()).toContain(t('machine.memory'));
    expect(m.text()).not.toContain('%');
    expect(m.text()).not.toContain('GB');
    expect(m.find((n) => n.tag === 'section').props['aria-busy']).toBe(true);
  });

  it('draws a line per core: its number from one, a bar as long as it is busy — calm, busy, full — and its percentage', () => {
    const { m, say } = strip();
    say(READING);
    m.render();
    const lines = classed(m, 'mcore');
    expect(lines.map((l) => textOf(l).trim().replace(/\s+/g, ' '))).toEqual(['1 90 %', '2 70 %', '3 20 %', '4 4 %']);
    expect(lines.map((l) => parts(classed(m, 'bar').find((g) => l.kids.includes(g)) as HostNode))).toEqual([[['danger', '90%']], [['wait', '70%']], [['run', '20%']], [['run', '4%']]]);
    // Drawn for the eye only: the percentage beside each says it.
    expect(classed(m, 'mcore').every((l) => l.kids.some((k) => typeof k !== 'string' && k.props['aria-hidden'] === true))).toBe(true);
  });

  it('sets the cores in two columns, the first half down the left one', () => {
    const { m, say } = strip();
    say(READING);
    m.render();
    expect((classed(m, 'mcores')[0]?.props['style'] as Record<string, string>)['gridTemplateRows']).toBe('repeat(2, auto)');
    say({ ...READING, cores: [0.1, 0.1, 0.1, 0.1, 0.1] });
    m.render();
    expect((classed(m, 'mcores')[0]?.props['style'] as Record<string, string>)['gridTemplateRows']).toBe('repeat(3, auto)');
  });

  it('says the whole processor, the cores and the load on hover — without the load where the system keeps none', () => {
    const { m, say, t } = strip();
    say(READING);
    m.render();
    expect(classed(m, 'mcores')[0]?.props['data-tip']).toBe(t('machine.cpuTip', { cpu: t('machine.percent', { n: 46 }), cores: 4, load: '4.27' }));
    const { load: _none, ...windows } = READING;
    say(windows);
    m.render();
    expect(classed(m, 'mcores')[0]?.props['data-tip']).toBe(t('machine.coresTip', { cpu: t('machine.percent', { n: 46 }), cores: 4 }));
  });

  it('says the memory in the reader’s language, Claude Code’s part of it first in the bar', () => {
    const { m, say, t } = strip('fr');
    say(READING);
    m.render();
    expect(m.text()).toContain('12,9');
    expect(m.text()).toContain('/ 16 Go');
    const bar = meter(m, t('machine.memoryLong'));
    expect(bar.props['aria-valuenow']).toBe(81);
    // 2.1 of 16 GB are Claude Code's; the rest of the 12.94 in use follows.
    expect(parts(bar)).toEqual([['claude', '13.1%'], ['ram', '67.8%']]);
    const en = strip('en');
    en.say(READING);
    en.m.render();
    expect(en.m.text()).toContain('12.9');
    expect(en.m.text()).toContain('/ 16 GB');
  });

  it('says the swap under the memory, as htop does — zero when none is kept, and nothing where the system does not say', () => {
    const { m, say, t } = strip('fr');
    say(READING);
    m.render();
    expect(m.text()).toContain(t('machine.swap'));
    expect(parts(meter(m, t('machine.swapLong')))).toEqual([['swap', '52%']]);
    expect(textOf(classed(m, 'mval')[1] as HostNode).replace(/\s+/g, ' ')).toContain('1 / 2 Go');
    say({ ...READING, swap: { used: 0, total: 0 } });
    m.render();
    expect(textOf(classed(m, 'mval')[1] as HostNode)).toContain(t('machine.gb', { n: '0' }));
    const { swap: _s, ...bare } = READING;
    say(bare);
    m.render();
    expect(m.text()).not.toContain(t('machine.swap'));
  });

  it('says what Claude Code takes: its share of the processor as a bar, with its memory beside — and how many processes that is, on hover', () => {
    const { m, say, t } = strip('fr');
    say(READING);
    m.render();
    expect(parts(meter(m, t('machine.claudeLong')))).toEqual([['claude', '6.1%']]);
    const value = classed(m, 'mval').at(-1) as HostNode;
    expect(textOf(value).replace(/\s+/g, ' ')).toContain('6 % · 2,1 Go');
    expect(classed(m, 'mclaude')[0]?.props['data-tip']).toBe(t('machine.claudeTip', { n: 14 }));
  });

  it('says nothing of Claude Code when the processes could not be listed: the memory is then all of one colour', () => {
    const { m, say, t } = strip();
    const { claude: _none, ...bare } = READING;
    say(bare);
    m.render();
    expect(classed(m, 'mclaude')).toHaveLength(0);
    expect(parts(meter(m, t('machine.memoryLong')))).toEqual([['ram', '80.9%']]);
  });

  it('says on a right-click what it is and how it is drawn, for the menu that offers the other way', () => {
    const bars = strip();
    expect(JSON.parse(String(bars.m.find((n) => n.tag === 'section').props['data-kv-menu']))).toMatchObject({ webviewSection: 'kvnMachine', kvnRings: false });
    const rings = strip('en', 'rings');
    expect(JSON.parse(String(rings.m.find((n) => n.tag === 'section').props['data-kv-menu']))).toMatchObject({ webviewSection: 'kvnMachine', kvnRings: true });
  });

  it('in the browser preview, where no host answers, shows sample readings', async () => {
    vi.useFakeTimers();
    const m = new Mounted(() => <MachineStrip ctx={testCtx()} />, { effects: true });
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
    m.render();
    expect(m.text()).toMatch(/\d+ %/);
  });
});

describe('MachineStrip as rings: the same machine, four dials', () => {
  const rings = (m: Mounted): HostNode[] => classed(m, 'mring');
  const said = (m: Mounted): string[] => rings(m).map((r) => textOf(r).trim().replace(/\s+/g, ' '));

  it('draws the processor, the memory, the swap, then Claude Code — each its share in the middle, what it is and how much under it', () => {
    const { m, say, t } = strip('fr', 'rings');
    say(READING);
    m.render();
    expect(said(m)).toEqual(['46 % CPU 4 cœurs', '81 % RAM 12,9 Go', '52 % Swp 1 Go', '6 % Claude 2,1 Go']);
    expect(rings(m).map((r) => (r.kids.find((k) => typeof k !== 'string' && k.props['role'] === 'meter') as HostNode).props['aria-label'])).toEqual([
      t('machine.cpuLong'),
      t('machine.memoryLong'),
      t('machine.swapLong'),
      t('machine.claudeLong'),
    ]);
    // No line per core here.
    expect(classed(m, 'mcore')).toHaveLength(0);
  });

  it('colours the processor’s ring as it is busy, and each other its own', () => {
    const { m, say } = strip('en', 'rings');
    say({ ...READING, cpu: 0.9 });
    m.render();
    expect(m.all((n) => String(n.props['className']).startsWith('ring-arc')).map(toneOf)).toEqual(['danger', 'ram', 'swap', 'claude']);
  });

  it('says the rest on hover: the cores and the load, the memory and the swap out of their whole, Claude Code’s processes', () => {
    const { m, say, t } = strip('fr', 'rings');
    say(READING);
    m.render();
    expect(rings(m).map((r) => r.props['data-tip'])).toEqual([
      t('machine.cpuTip', { cpu: t('machine.percent', { n: 46 }), cores: 4, load: '4,27' }),
      `12,9${t('machine.ofGb', { n: '16' })}`,
      `1${t('machine.ofGb', { n: '2' })}`,
      t('machine.claudeTip', { n: 14 }),
    ]);
  });

  it('leaves out the ring of what the system does not say, and shows an empty swap as an empty ring', () => {
    const { m, say } = strip('fr', 'rings');
    const { swap: _s, claude: _c, ...bare } = READING;
    say(bare);
    m.render();
    expect(said(m)).toEqual(['46 % CPU 4 cœurs', '81 % RAM 12,9 Go']);
    say({ ...READING, swap: { used: 0, total: 0 } });
    m.render();
    expect(said(m)[2]).toBe('0 % Swp 0 Go');
  });

  it('keeps its place before the first reading: the rings, empty', () => {
    const { m } = strip('en', 'rings');
    expect(rings(m).length).toBeGreaterThanOrEqual(2);
    expect(m.text()).not.toContain('%');
    expect(m.all((n) => String(n.props['className']).startsWith('ring-arc'))).toHaveLength(0);
  });
});

describe('the gauges', () => {
  it('loadTone: working under six tenths, orange from there, in danger from eighty-five percent', () => {
    expect([0, 0.59, 0.6, 0.84, 0.85, 1].map(loadTone)).toEqual(['run', 'run', 'wait', 'wait', 'danger', 'danger']);
  });

  it('Bar: its parts side by side, each as wide as its share and in its tone', () => {
    const m = new Mounted(() => <Bar parts={[{ share: 0.25, tone: 'claude' }, { share: 0.5, tone: 'ram' }]} animate />);
    expect(parts(m.find((n) => String(n.props['className']).split(' ').includes('bar')))).toEqual([['claude', '25%'], ['ram', '50%']]);
  });

  it('Bar: a share too small to see still shows where it is asked to, one of nothing does not, and the parts never run past the end', () => {
    const bar = (m: Mounted): HostNode => m.find((n) => String(n.props['className']).split(' ').includes('bar'));
    const tiny = new Mounted(() => <Bar parts={[{ share: 0.001, tone: 'claude' }, { share: 0, tone: 'ram' }]} seen={2} />);
    expect(parts(bar(tiny))).toEqual([['claude', '2%']]);
    // A limit's bar says exactly its use: no least width there.
    expect(parts(bar(new Mounted(() => <Bar parts={[{ share: 0.001, tone: 'run' }]} />)))).toEqual([['run', '0.1%']]);
    const over = new Mounted(() => <Bar parts={[{ share: 0.7, tone: 'claude' }, { share: 0.6, tone: 'ram' }]} />);
    expect(parts(bar(over))).toEqual([['claude', '70%'], ['ram', '30%']]);
  });

  it('Bar: a meter when it is named — it says its whole — and for the eye only when not', () => {
    const named = new Mounted(() => <Bar parts={[{ share: 0.25, tone: 'claude' }, { share: 0.5, tone: 'ram' }]} label="Memory" />);
    const bar = named.find((n) => n.props['role'] === 'meter');
    expect([bar.props['aria-label'], bar.props['aria-valuenow']]).toEqual(['Memory', 75]);
    const bare = new Mounted(() => <Bar parts={[{ share: 0.5, tone: 'run' }]} />);
    expect(bare.find((n) => String(n.props['className']).split(' ').includes('bar')).props['aria-hidden']).toBe(true);
  });

  it('Ring: an arc as long as the share, from the top — none for nothing yet — and a meter that says it', () => {
    const quarter = new Mounted(() => <Ring share={0.25} tone="ram" label="Memory" animate />);
    const arc = quarter.find((n) => String(n.props['className']).startsWith('ring-arc'));
    expect(toneOf(arc)).toBe('ram');
    expect(Number(arc.props['strokeDashoffset'])).toBeCloseTo(RING_LENGTH * 0.75, 1);
    expect(quarter.find((n) => n.props['role'] === 'meter').props['aria-valuenow']).toBe(25);
    const over = new Mounted(() => <Ring share={1.4} tone="swap" label="Swap" animate />);
    expect(Number(over.find((n) => String(n.props['className']).startsWith('ring-arc')).props['strokeDashoffset'])).toBe(0);
    const none = new Mounted(() => <Ring share={undefined} tone="ram" label="Memory" animate />);
    expect(none.all((n) => String(n.props['className']).startsWith('ring-arc'))).toHaveLength(0);
    // A share of nothing draws no arc either: its round end would show as a dot.
    const empty = new Mounted(() => <Ring share={0} tone="swap" label="Swap" animate />);
    expect(empty.all((n) => String(n.props['className']).startsWith('ring-arc'))).toHaveLength(0);
    expect(empty.find((n) => n.props['role'] === 'meter').props['aria-valuenow']).toBe(0);
  });

  it('formatGb: one decimal under ten, as the language writes it — and none for a round total', () => {
    expect(formatGb(12.94 * GB, 'fr')).toBe('12,9');
    expect(formatGb(12.94 * GB, 'en')).toBe('12.9');
    expect(formatGb(16 * GB, 'en')).toBe('16');
    expect(formatGb(0.93 * GB, 'fr')).toBe('0,9');
  });
});
