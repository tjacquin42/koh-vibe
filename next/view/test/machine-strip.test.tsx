import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HostMessage, MachineView, ViewMessage } from '../../src/shared/protocol';
import type { Bridge } from '../src/bridge';
import { cells, CoreBars, levelOf, MemoryCells, Sparkline, sparkArea } from '../src/components/atoms/Gauges';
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
  history: [0.1, 0.3, 0.46],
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
function strip(language = 'en') {
  vi.useFakeTimers();
  const h = host();
  let bridge = h.bridge;
  const m = new Mounted(() => <MachineStrip ctx={testCtx({ bridge, language })} />, { effects: true });
  return { ...h, m, t: translator(language), swap: (next: Bridge): void => void ((bridge = next), m.render()) };
}
const classed = (m: Mounted, name: string): HostNode[] => m.all((n) => String(n.props['className'] ?? '').split(' ').includes(name));

describe('MachineStrip: how the machine is doing, above the processes', () => {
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

  it('keeps its place before the first reading, with nothing made up', () => {
    const { m, t } = strip();
    expect(m.text()).toContain(t('machine.cpu'));
    expect(m.text()).toContain(t('machine.memory'));
    expect(m.text()).not.toMatch(/\d/);
    expect(m.find((n) => n.tag === 'section').props['aria-busy']).toBe(true);
  });

  it('says the processor and the memory, in the reader’s language', () => {
    const { m, say } = strip('fr');
    say(READING);
    m.render();
    expect(m.text()).toContain('46 %');
    expect(m.text()).toContain('12,9');
    expect(m.text()).toContain('/ 16 Go');
    const en = strip('en');
    en.say(READING);
    en.m.render();
    expect(en.m.text()).toContain('12.9');
    expect(en.m.text()).toContain('/ 16 GB');
  });

  it('says what Claude Code takes of each, and how many processes that is', () => {
    const { m, say, t } = strip('fr');
    say(READING);
    m.render();
    const feet = classed(m, 'mfoot').filter((n) => !String(n.props['className']).includes('mline'));
    const shares = feet.map(textOf);
    expect(shares[0]).toContain(t('machine.claude'));
    expect(shares[0]).toContain('6 %');
    expect(shares[1]).toContain('2,1 Go');
    expect(feet[0]?.props['data-tip']).toBe(t('machine.claudeTip', { n: 14 }));
  });

  it('says the load under the processor and the swap under the memory, as htop does', () => {
    const { m, say, t } = strip('fr');
    say(READING);
    m.render();
    const lines = classed(m, 'mline').map(textOf);
    expect(lines[0]).toContain(t('machine.load'));
    expect(lines[0]).toContain('4,27');
    expect(lines[1]).toContain(t('machine.swap'));
    expect(lines[1]).toContain('1');
    expect(lines[1]).toContain('/ 2 Go');
  });

  it('says a swap nothing is in as zero, and leaves out what the system does not say', () => {
    const { m, say, t } = strip('fr');
    say({ ...READING, swap: { used: 0, total: 0 } });
    m.render();
    expect(classed(m, 'mline').map(textOf)[1]).toContain(t('machine.gb', { n: '0' }));
    const { swap: _s, load: _l, ...bare } = READING;
    say(bare);
    m.render();
    expect(classed(m, 'mline')).toHaveLength(0);
  });

  it('says nothing of Claude Code when the processes could not be listed', () => {
    const { m, say } = strip();
    const { claude: _none, ...bare } = READING;
    say(bare);
    m.render();
    expect(classed(m, 'mfoot').filter((n) => !String(n.props['className']).includes('mline'))).toHaveLength(0);
  });

  it('tells the cores and the load on hover — and the cores alone where the system keeps no load', () => {
    const { m, say, t } = strip();
    say(READING);
    m.render();
    expect(classed(m, 'mtile')[0]?.props['data-tip']).toBe(t('machine.cpuTip', { cores: 4, load: '4.27' }));
    const { load: _none, ...windows } = READING;
    say(windows);
    m.render();
    expect(classed(m, 'mtile')[0]?.props['data-tip']).toBe(t('machine.cores', { n: 4 }));
  });

  it('draws one bar per core, and marks the processor’s number as the bars are: calm, busy, full', () => {
    const { m, say } = strip();
    say(READING);
    m.render();
    expect(classed(m, 'core').map((n) => n.props['data-level'])).toEqual(['high', 'mid', 'low', 'low']);
    expect(classed(m, 'mv')[0]?.props['data-level']).toBe('low');
    say({ ...READING, cpu: 0.9 });
    m.render();
    expect(classed(m, 'mv')[0]?.props['data-level']).toBe('high');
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

describe('the gauges', () => {
  it('levelOf: calm under six tenths, busy from there, full from eighty-five percent', () => {
    expect([0, 0.59, 0.6, 0.84, 0.85, 1].map(levelOf)).toEqual(['low', 'low', 'mid', 'mid', 'high', 'high']);
  });

  it('CoreBars: each bar as high as its core is busy, never quite nothing — an idle core still shows it is there', () => {
    const m = new Mounted(() => <CoreBars cores={[1, 0.5, 0]} animate />);
    const bars = m.all((n) => String(n.props['className']).split(' ').includes('core'));
    expect(bars.map((n) => (n.props['style'] as Record<string, string>)['--h'])).toEqual(['100%', '50%', '8%']);
    expect(m.find((n) => String(n.props['className']).includes('cores')).props['aria-hidden']).toBe(true);
  });

  it('cells: the memory in cells — Claude Code’s first, then the rest in use, then what is free', () => {
    expect(cells({ used: 8, total: 16 }, 4, 10)).toEqual(['claude', 'claude', 'claude', 'used', 'used', 'free', 'free', 'free', 'free', 'free']);
    // A share too small for a cell still gets one: it is there.
    expect(cells({ used: 8, total: 16 }, 0.1, 10).filter((c) => c === 'claude')).toHaveLength(1);
    expect(cells({ used: 8, total: 16 }, 0, 10)).not.toContain('claude');
    // Never more cells than the memory in use, nor than there are.
    expect(cells({ used: 2, total: 16 }, 9, 10).filter((c) => c !== 'free')).toHaveLength(1);
    expect(cells({ used: 32, total: 16 }, 0, 10)).toHaveLength(10);
    expect(cells({ used: 0, total: 0 }, 0, 4)).toEqual(['free', 'free', 'free', 'free']);
  });

  it('MemoryCells: a meter that says the share in use', () => {
    const m = new Mounted(() => <MemoryCells memory={{ used: 4, total: 16 }} claude={0} label="Memory" animate={false} />);
    const meter = m.find((n) => n.props['role'] === 'meter');
    expect([meter.props['aria-label'], meter.props['aria-valuenow']]).toEqual(['Memory', 25]);
  });

  it('sparkArea: the curve’s outline over its slots — the last reading at the right edge, the older ones to its left, closed along the bottom', () => {
    expect(sparkArea([0, 1, 0.5], 100, 20, 3)).toBe('M0,20 L0,20 L50,0 L100,10 L100,20 Z');
    // Fewer readings than slots: the curve comes in from the right, and does not stretch.
    expect(sparkArea([0, 1, 0.5], 100, 20, 5)).toBe('M50,20 L50,20 L75,0 L100,10 L100,20 Z');
    // More: the last ones.
    expect(sparkArea([0.9, 0, 1, 0.5], 100, 20, 3)).toBe('M0,20 L0,20 L50,0 L100,10 L100,20 Z');
    expect(sparkArea([], 100, 20, 3)).toBe('');
  });

  it('Sparkline: draws nothing before there is a reading', () => {
    expect(new Mounted(() => <Sparkline points={[]} />).tree).toEqual([]);
    expect(new Mounted(() => <Sparkline points={[0.2, 0.4]} />).all((n) => n.tag === 'path')).toHaveLength(2);
  });

  it('formatGb: one decimal under ten, as the language writes it — and none for a round total', () => {
    expect(formatGb(12.94 * GB, 'fr')).toBe('12,9');
    expect(formatGb(12.94 * GB, 'en')).toBe('12.9');
    expect(formatGb(16 * GB, 'en')).toBe('16');
    expect(formatGb(0.93 * GB, 'fr')).toBe('0,9');
  });
});
