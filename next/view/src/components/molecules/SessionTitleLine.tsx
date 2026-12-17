import type { SessionView } from '../../../../src/shared/protocol';
import type { ViewCtx } from '../../context';
import { formatAge } from '../../format';
import { Icon } from '../atoms/Icon';
import { SessionName } from '../atoms/SessionName';

/**
 * A conversation's name and its age — since it last moved, or since it
 * ended — on one line: what its row in the list shows, and its card on the
 * cockpit's board. A pin before the age when it is pinned (17/12).
 */
export function SessionTitleLine({ ctx, s }: { ctx: ViewCtx; s: SessionView }) {
  return (
    <span className="l1">
      <span className="ttl conv-ttl">
        <SessionName s={s} t={ctx.t} animate={ctx.animate} />
      </span>
      {s.pinned === true && (
        <span className="pin-mark" role="img" aria-label={ctx.t('row.pinned')}>
          <Icon name="pin" />
        </span>
      )}
      <span className="tm">{formatAge(ctx.now - (s.endedAt ?? s.lastEventAt), ctx.t)}</span>
    </span>
  );
}
