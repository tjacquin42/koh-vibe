import type { ReactNode } from 'react';
import { clamp } from '../../lib/clamp';
import { cx } from '../../lib/cx';

/** What a part of a bar is, hence its colour (app.css `--tone`): working, waiting, in danger — or, for the machine, the memory, the swap, Claude Code's share. */
export type BarTone = 'run' | 'wait' | 'danger' | 'ram' | 'swap' | 'claude';

/**
 * A bar: a track, and its parts side by side, each as wide as its share
 * (0 to 1) of the whole — the one bar of the views: a limit's use
 * (atoms/Meter.tsx), a conversation's share of the spending, the machine's
 * cores, memory and swap. A part of nothing is not drawn, and the parts
 * never run past the end: the last ones give way. `seen`, in percent, is the
 * least a part shows: a share too small to see is still there.
 *
 * Named, it is a meter that says its whole; unnamed, it is for the eye only,
 * beside a number that says the same. `children`: a mark over it — the pace.
 */
export function Bar({ parts, label, animate = false, seen = 0, children }: { parts: readonly { share: number; tone: BarTone }[]; label?: string; animate?: boolean; seen?: number; children?: ReactNode }) {
  let room = 100;
  const drawn = parts.flatMap((p) => {
    const width = p.share <= 0 ? 0 : Math.min(room, Math.max(seen, Math.round(p.share * 1_000) / 10));
    if (width <= 0) return [];
    room -= width;
    return [{ tone: p.tone, width }];
  });
  const whole = Math.round(clamp(parts.reduce((sum, p) => sum + Math.max(0, p.share), 0)) * 100);
  const a11y = label === undefined ? { 'aria-hidden': true as const } : { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': whole, 'aria-label': label };
  return (
    <span className={cx('bar', animate && 'moving')} {...a11y}>
      {drawn.map((p) => (
        <span key={p.tone} className={`fill tone-${p.tone}`} style={{ width: `${p.width}%` }} />
      ))}
      {children}
    </span>
  );
}
