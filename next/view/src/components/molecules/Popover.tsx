import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { opensDown } from '../../lib/place';

/**
 * A small window floating by the button that opened it, over whatever is
 * there — it moves nothing (14/11). It belongs to the row of that button, so a
 * folder's shows whether the folder is folded or not.
 *
 * Placed against the window, not the list: the list scrolls and would cut it.
 * It opens under the button, or above when there is more room there, never
 * past the window's edge (it scrolls inside if it must) — placed again when
 * what it holds grows or shrinks. A click elsewhere,
 * Escape, or the list scrolling away from its row closes it.
 */
const GAP = 4;
const MARGIN = 8;

/** A point instead of a button: a right-click opens there (21/11). */
export interface Point {
  x: number;
  y: number;
}

/**
 * Where a box `width` × `height` opened at `at` goes: right and down from the
 * point, or left / up when the window has more room that way — always inside
 * it, scrolling inside if it must.
 */
export function placeAt(at: Point, width: number, height: number, win: { width: number; height: number }): CSSProperties {
  const below = win.height - at.y - MARGIN;
  const above = at.y - MARGIN;
  const down = opensDown(height, below, above);
  const left = at.x + width <= win.width - MARGIN ? at.x : Math.max(MARGIN, at.x - width);
  return down
    ? { top: at.y, left, maxHeight: below, transformOrigin: 'top left' }
    : { bottom: win.height - at.y, left, maxHeight: above, transformOrigin: 'bottom left' };
}

/**
 * Where a box `width` × `height` goes by the button that opened it: under it,
 * or above when there is more room there, right-aligned on the button but never
 * past the window's left edge either (15/11) — scrolling inside if it must.
 */
export function placeBeside(anchor: { top: number; bottom: number; right: number }, width: number, height: number, win: { width: number; height: number }): CSSProperties {
  const below = win.height - anchor.bottom - GAP - MARGIN;
  const above = anchor.top - GAP - MARGIN;
  const right = Math.min(Math.max(MARGIN, win.width - anchor.right), Math.max(MARGIN, win.width - MARGIN - width));
  return opensDown(height, below, above)
    ? { top: anchor.bottom + GAP, right, maxHeight: below }
    : { bottom: win.height - anchor.top + GAP, right, maxHeight: above, transformOrigin: 'bottom right' };
}

export function Popover({
  label,
  onClose,
  at,
  role = 'dialog',
  leaving = false,
  children,
}: {
  label: string;
  onClose(): void;
  at?: Point;
  role?: 'dialog' | 'menu';
  /** Fading out, about to go: it answers nothing more (21/11). */
  leaving?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    const placeIt = (): void => {
      const win = { width: window.innerWidth, height: window.innerHeight };
      if (at !== undefined) {
        setPlace(placeAt(at, el.offsetWidth, el.scrollHeight, win));
        return;
      }
      const anchor = el.parentElement?.getBoundingClientRect();
      if (anchor === undefined) return;
      // Its layout width: the opening animation scales it down a little, and a width read
      // through it left the box a few pixels past the window's left edge (21/11).
      setPlace(placeBeside(anchor, el.offsetWidth, el.scrollHeight, win));
    };
    placeIt();
    // Placed again whenever what it holds changes size (17/12): a right-click menu
    // that turns into a wider question was left where the narrow menu fitted, cut
    // off by the window's edge. Never cut, whatever it comes to hold.
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(placeIt);
    watch.observe(el);
    return () => watch.disconnect();
  }, [at]);
  // The latest `onClose`, read when an event comes: callers pass a new function at each
  // render, and listening again at each snapshot would add and remove five listeners for nothing.
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  useEffect(() => {
    const away = (e: PointerEvent): void => {
      const el = box.current;
      // The button that opened it toggles it itself: a press on it is not « elsewhere ».
      const opener = at === undefined ? el?.parentElement?.querySelector('[aria-expanded="true"]') : undefined;
      if (el !== null && !el.contains(e.target as Node) && !(opener?.contains(e.target as Node) ?? false)) closing.current();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closing.current();
    };
    // Fixed to the window, it would stay put while its row scrolls away.
    const scrolled = (e: Event): void => {
      if (!(box.current?.contains(e.target as Node) ?? false)) closing.current();
    };
    // A right-click menu: the editor took the focus, or the window changed size —
    // it closes, as a native one does. A box one types in stays open.
    const gone = (): void => {
      if (at !== undefined) closing.current();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('blur', gone);
    window.addEventListener('resize', gone);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('blur', gone);
      window.removeEventListener('resize', gone);
    };
  }, [at]);
  return (
    <div ref={box} className={cx('popover', at !== undefined && 'at-point', leaving && 'leaving')} role={role} aria-label={label} aria-hidden={leaving || undefined} style={place}>
      {children}
    </div>
  );
}
