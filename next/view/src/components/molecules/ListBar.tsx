import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

/**
 * The line above a list, whatever the list is: a few words on the left (how
 * old it is) and, at the right, what can be done to it as a whole — read it
 * again, fold every section.
 */
export function ListBar({ lead, className, children }: { lead?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cx('cloudbar', className)}>
      <span>{lead}</span>
      <span className="cloudbar-act">{children}</span>
    </div>
  );
}
