import type { RefObject } from 'react';
import { usePanes } from './usePanes';
import { stepIn, useSwipe } from './useSwipe';

/**
 * Going from one section of a view to another — the sidebar's tabs, the
 * cockpit's views: a click on a tab (`select`) or two fingers left or right
 * over `area`, the next section pushed in as macOS moves between its spaces
 * (21/11), from the side its place in `order` says. `onSelect` keeps the
 * choice; `enabled` is off while something else covers the sections.
 */
export function usePaneNav<T extends string>(area: RefObject<HTMLElement | null>, order: readonly T[], current: T, animate: boolean, onSelect: (next: T) => void, enabled = true) {
  const panes = usePanes(current, animate);
  const select = (next: T, focus = false): void => {
    panes.go(next, order.indexOf(next) >= order.indexOf(current) ? 1 : -1, focus);
    onSelect(next);
  };
  useSwipe(area, enabled, {
    can: (step) => stepIn(order, current, step) !== undefined,
    drag: panes.drag,
    release: panes.release,
    step: (step) => {
      const next = stepIn(order, current, step);
      if (next !== undefined) select(next, true);
    },
  });
  return { panes, select };
}
