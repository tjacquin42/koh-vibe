import type { ReactNode } from 'react';
import { IconButton } from '../atoms/IconButton';
import { Popover } from './Popover';

/**
 * The « ⋯ » at the end of a heading and what it opens: a small window
 * floating under the button, over what is there — shown whether the section
 * is folded or not (14/11). Whoever uses it keeps whether it is open.
 */
export function MoreMenu({ label, open, onToggle, onClose, children }: { label: string; open: boolean; onToggle(): void; onClose(): void; children: ReactNode }) {
  return (
    <>
      <IconButton icon="more" label={label} expanded={open} onClick={onToggle} />
      {open && (
        <Popover label={label} onClose={onClose}>
          {children}
        </Popover>
      )}
    </>
  );
}
