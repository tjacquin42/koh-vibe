import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx';

/**
 * The box of an artifact on a line, wherever it shows: its line and its tools
 * sit in it, and what it takes in — a drag, a right-click menu — is set here.
 * What a row is for (the Artifacts tab, a folder of conversations) stays with
 * the row.
 */
export function ArtifactFrame({ busy, menu, className, children, ...rest }: HTMLAttributes<HTMLDivElement> & { busy: boolean; menu: string | undefined }) {
  return (
    <div className={cx('arow', busy && 'busy', className)} aria-busy={busy} data-kv-menu={menu} {...rest}>
      <div className="arow-line">{children}</div>
    </div>
  );
}
