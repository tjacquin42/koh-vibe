import type { ReactNode } from 'react';
import { clamp } from '../../lib/clamp';
import { cx } from '../../lib/cx';
import type { BarTone } from './Bar';

/** How a load reads, as a tone: working under six tenths, waiting-orange from there, in danger from eighty-five percent. */
export function loadTone(share: number): BarTone {
  return share >= 0.85 ? 'danger' : share >= 0.6 ? 'wait' : 'run';
}

const RING_R = 21;
/** The ring's whole way round, in its own units: an arc is that, less what is not used. */
export const RING_LENGTH = 2 * Math.PI * RING_R;

/**
 * A ring: an arc as long as the share (0 to 1), from the top, in its tone's
 * colour, and in its middle whatever says it — a meter. No share yet draws
 * the ring empty, and a share of nothing no arc at all: its round end would
 * show as a dot.
 */
export function Ring({ share, tone, label, animate, children }: { share: number | undefined; tone: BarTone; label: string; animate: boolean; children?: ReactNode }) {
  const s = share === undefined ? undefined : clamp(share);
  return (
    <span className={cx('ring', animate && 'moving')} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s === undefined ? undefined : Math.round(s * 100)} aria-label={label}>
      <svg viewBox="0 0 52 52" aria-hidden>
        <circle className="ring-track" cx="26" cy="26" r={RING_R} />
        {s !== undefined && s > 0 && <circle className={`ring-arc tone-${tone}`} cx="26" cy="26" r={RING_R} strokeDasharray={RING_LENGTH} strokeDashoffset={RING_LENGTH * (1 - s)} />}
      </svg>
      {children !== undefined && <b className="ring-v">{children}</b>}
    </span>
  );
}
