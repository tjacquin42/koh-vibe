import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';

/**
 * The sidebar's tabs share one scroller, so a tab opens wherever the last one
 * was left. A list left only for a moment — an artifact taken to the folders
 * of conversations and back (09/12) — is found again where it was: `leave`
 * remembers where it stood and shows what comes next from its top; `back`
 * asks for the place again, given once the list is drawn anew (`drawn`
 * changes) — before that, the other list's height would cut it short.
 */
export function useScrollKeep(scroller: RefObject<Pick<HTMLElement, 'scrollTop'> | null>, drawn: unknown): { leave(): void; back(): void } {
  const kept = useRef<number | undefined>(undefined);
  const due = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (due.current !== undefined && el !== null) el.scrollTop = due.current;
    due.current = undefined;
  }, [scroller, drawn]);
  return useMemo(
    () => ({
      leave: (): void => {
        const el = scroller.current;
        if (el === null) return;
        kept.current = el.scrollTop;
        el.scrollTop = 0;
      },
      back: (): void => {
        due.current = kept.current;
        kept.current = undefined;
      },
    }),
    [scroller],
  );
}
