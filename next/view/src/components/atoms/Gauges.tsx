import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

/**
 * The gauges of the machine's meters (organisms/MachineStrip.tsx, 09/12): a
 * bar, whole or in parts, and a ring — what `htop` draws with characters,
 * drawn. A gauge that is named is a meter for a screen reader; one that is
 * not is for the eye only, beside a number that says the same.
 */

export type Level = 'low' | 'mid' | 'high';

/** How a share reads: calm, busy from six tenths, full from eighty-five percent. */
export function levelOf(share: number): Level {
  return share >= 0.85 ? 'high' : share >= 0.6 ? 'mid' : 'low';
}

/** What a part of a gauge is, hence its colour: the processor by how busy it is, the memory, the swap, Claude Code's share. */
export type GaugeKind = Level | 'ram' | 'swap' | 'claude';

const clamp = (share: number): number => Math.min(1, Math.max(0, share));
/** The least a part shows, in percent: a share too small to see is still there. */
const SEEN = 2;

/**
 * A bar: its parts side by side, each as wide as its share (0 to 1) of the
 * whole. A part of nothing is not drawn, and the parts never run past the
 * end: the last ones give way.
 */
export function Gauge({ parts, label, animate }: { parts: readonly { share: number; kind: GaugeKind }[]; label?: string; animate: boolean }) {
  let room = 100;
  const drawn = parts.flatMap((p) => {
    const width = p.share <= 0 ? 0 : Math.min(room, Math.max(SEEN, Math.round(p.share * 1_000) / 10));
    if (width <= 0) return [];
    room -= width;
    return [{ kind: p.kind, width }];
  });
  const whole = Math.round(clamp(parts.reduce((sum, p) => sum + Math.max(0, p.share), 0)) * 100);
  const a11y = label === undefined ? { 'aria-hidden': true as const } : { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': whole, 'aria-label': label };
  return (
    <span className={cx('gauge', animate && 'moving')} {...a11y}>
      {drawn.map((p) => (
        <i key={p.kind} className="gpart" data-kind={p.kind} style={{ width: `${p.width}%` }} />
      ))}
    </span>
  );
}

const RING_R = 21;
/** The ring's whole way round, in its own units: an arc is that, less what is not used. */
export const RING_LENGTH = 2 * Math.PI * RING_R;

/**
 * A ring: an arc as long as the share (0 to 1), from the top, and in its
 * middle whatever says it. No share yet draws the ring empty, and a share of
 * nothing no arc at all — its round end would show as a dot.
 */
export function Ring({ share, kind, label, animate, children }: { share: number | undefined; kind: GaugeKind; label: string; animate: boolean; children?: ReactNode }) {
  const s = share === undefined ? undefined : clamp(share);
  return (
    <span className={cx('ring', animate && 'moving')} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s === undefined ? undefined : Math.round(s * 100)} aria-label={label}>
      <svg viewBox="0 0 52 52" aria-hidden>
        <circle className="ring-track" cx="26" cy="26" r={RING_R} />
        {s !== undefined && s > 0 && <circle className="ring-arc" data-kind={kind} cx="26" cy="26" r={RING_R} strokeDasharray={RING_LENGTH} strokeDashoffset={RING_LENGTH * (1 - s)} />}
      </svg>
      {children !== undefined && <b className="ring-v">{children}</b>}
    </span>
  );
}
