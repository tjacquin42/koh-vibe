import type { SessionView } from '../../../../src/shared/protocol';
import type { ViewCtx } from '../../context';
import { formatAge } from '../../format';
import { SessionName } from '../atoms/SessionName';

/**
 * A conversation's name and its age — since it last moved, or since it
 * ended — on one line: what its row in the list shows, and its card on the
 * cockpit's board.
 */
export function SessionTitleLine({ ctx, s }: { ctx: ViewCtx; s: SessionView }) {
  return (
    <span className="l1">
      <span className="ttl conv-ttl">
        <SessionName s={s} t={ctx.t} animate={ctx.animate} />
      </span>
      <span className="tm">{formatAge(ctx.now - (s.endedAt ?? s.lastEventAt), ctx.t)}</span>
    </span>
  );
}
