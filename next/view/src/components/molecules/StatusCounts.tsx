import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { SessionView } from '../../../../src/shared/protocol';
import type { Translate } from '../../i18n';
import { cx } from '../../lib/cx';
import { COUNT_TONES, inTone, type CountTone } from '../../sections';

const LABEL = { wait: 'cockpit.count.waiting', run: 'cockpit.count.running', done: 'cockpit.count.done' } as const;

/** What a count is called: in English in every language, as the cockpit's views are named. */
export function countLabel(tone: CountTone, t: Translate): string {
  return t(LABEL[tone]);
}

/**
 * One count — waiting for you, working or finished: its number and its name
 * in the middle of its box, on one line, the name under the number where the
 * box is too narrow, never cut. The one drawing for the sidebar and the
 * cockpit (09/12): a plain box, or with `button` a button — what the
 * sidebar's count is, which lists its conversations (organisms/StatusPeek.tsx).
 */
export function StatusCount({ n, tone, t, className, button }: { n: number; tone: CountTone; t: Translate; className?: string | false; button?: ButtonHTMLAttributes<HTMLButtonElement> }) {
  const classes = cx('count', `tone-${tone}`, className);
  const ink = (
    <span className="count-ink">
      <b>{n}</b>
      <span>{countLabel(tone, t)}</span>
    </span>
  );
  return button === undefined ? (
    <div className={classes}>{ink}</div>
  ) : (
    <button type="button" className={classes} {...button}>
      {ink}
    </button>
  );
}

/**
 * The three counts of the open conversations among `sessions`, over the
 * sidebar's list and the cockpit's views (16/11). `peek` draws each count
 * instead, in the sidebar: the count that shows its conversations on hover.
 */
export function StatusCounts({ sessions, t, peek }: { sessions: readonly SessionView[]; t: Translate; peek?: (tone: CountTone) => ReactNode }) {
  return <div className="counts">{COUNT_TONES.map((tone) => peek?.(tone) ?? <StatusCount key={tone} n={inTone(sessions, tone).length} tone={tone} t={t} />)}</div>;
}
