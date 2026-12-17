import { useEffect, useRef, useState, type DragEvent } from 'react';
import { leftBox } from '../lib/dnd';

/** How long something carried must stay over a tab before the tab opens: long enough not to open one merely crossed. */
export const SPRING_MS = 320;

/**
 * A tab that opens under what is carried over it (09/12), as a folder of the
 * Finder springs open: `armed` from the moment the pointer comes over it,
 * `open` once it has stayed. Leaving it — or letting go over it — calls the
 * whole thing off.
 */
export function useSpringOpen(open: () => void) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The one of the last draw: the wait began under an earlier one.
  const latest = useRef(open);
  latest.current = open;
  const stop = (): void => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setArmed(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    armed,
    props: {
      // Fired again over each of the tab's own children: the wait already runs.
      onDragEnter: (): void => {
        if (timer.current !== undefined) return;
        setArmed(true);
        timer.current = setTimeout(() => {
          stop();
          latest.current();
        }, SPRING_MS);
      },
      onDragOver: (e: DragEvent): void => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      },
      onDragLeave: (e: DragEvent): void => {
        if (leftBox(e)) stop();
      },
      // Let go of on the tab itself: nothing is in hand any more to carry further.
      onDrop: (e: DragEvent): void => {
        e.preventDefault();
        stop();
      },
    },
  };
}
