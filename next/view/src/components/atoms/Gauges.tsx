import type { CSSProperties } from 'react';
import { cx } from '../../lib/cx';

/**
 * The gauges of the machine's meters (organisms/MachineStrip.tsx, 09/12): a
 * bar per core, the memory in cells, and the curve of the last readings —
 * what `htop` draws with characters, drawn. None of them says anything to a
 * screen reader that the numbers beside them do not say: the bars and the
 * curve are hidden from it, and the memory is one meter.
 */

export type Level = 'low' | 'mid' | 'high';

/** How a share reads: calm, busy from six tenths, full from eighty-five percent. */
export function levelOf(share: number): Level {
  return share >= 0.85 ? 'high' : share >= 0.6 ? 'mid' : 'low';
}

/** The least a bar shows: an idle core is still there. */
const FLOOR = 8;

/** One bar per core, as high as the core is busy. */
export function CoreBars({ cores, animate }: { cores: readonly number[]; animate: boolean }) {
  return (
    <span className={cx('cores', animate && 'moving')} aria-hidden>
      {cores.map((share, i) => (
        // Cores have no name but their place.
        <i key={i} className="core" data-level={levelOf(share)} style={{ '--h': `${Math.max(FLOOR, Math.round(share * 100))}%` } as CSSProperties} />
      ))}
    </span>
  );
}

export type Cell = 'claude' | 'used' | 'free';

/**
 * The memory in `n` cells: Claude Code's first, then the rest in use, then
 * what is free. A share too small for a cell still gets one — it is there —
 * and the cells in use never outnumber the memory in use.
 */
export function cells(memory: { used: number; total: number }, claude: number, n: number): Cell[] {
  const share = (bytes: number): number => (memory.total <= 0 ? 0 : Math.min(1, Math.max(0, bytes / memory.total)));
  const used = Math.round(share(memory.used) * n);
  const ours = Math.min(used, claude <= 0 ? 0 : Math.max(1, Math.round(share(claude) * n)));
  return Array.from({ length: n }, (_, i) => (i < ours ? 'claude' : i < used ? 'used' : 'free'));
}

/** How many cells the memory is drawn in. */
const CELLS = 24;

export function MemoryCells({ memory, claude, label, animate }: { memory: { used: number; total: number }; claude: number; label: string; animate: boolean }) {
  const percent = memory.total <= 0 ? 0 : Math.round(Math.min(1, memory.used / memory.total) * 100);
  return (
    <span className={cx('mcells', animate && 'moving')} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}>
      {cells(memory, claude, CELLS).map((kind, i) => (
        <i key={i} className="mcell" data-kind={kind} />
      ))}
    </span>
  );
}

const point = (n: number): string => String(Number(n.toFixed(1)));

/**
 * The outline of the curve under which the area is filled, in a box `w` by
 * `h`: the readings (0 to 1) over `slots` places, the last one at the right
 * edge. With fewer readings than places the curve comes in from the right —
 * it never stretches to fill the box — and with more, the last ones show.
 */
export function sparkArea(points: readonly number[], w: number, h: number, slots: number): string {
  const shown = points.slice(-slots);
  if (shown.length === 0) return '';
  const step = slots > 1 ? w / (slots - 1) : 0;
  const at = shown.map((p, i) => `${point(w - (shown.length - 1 - i) * step)},${point(h - Math.min(1, Math.max(0, p)) * h)}`);
  const left = point(w - (shown.length - 1) * step);
  return `M${left},${point(h)} ${at.map((xy) => `L${xy}`).join(' ')} L${point(w)},${point(h)} Z`;
}

const SPARK_W = 100;
const SPARK_H = 24;
/** As many places as the host keeps readings (host machine.ts): two minutes. */
const SPARK_SLOTS = 60;

/** The curve of the last readings: an area, and its upper edge as a line. */
export function Sparkline({ points }: { points: readonly number[] }) {
  const area = sparkArea(points, SPARK_W, SPARK_H, SPARK_SLOTS);
  if (area === '') return null;
  // The same outline without its way down and back along the bottom.
  const line = `M${area.slice(area.indexOf('L') + 1, area.lastIndexOf(' L'))}`;
  return (
    <svg className="spark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden>
      <path className="spark-area" d={area} />
      <path className="spark-line" d={line} />
    </svg>
  );
}
