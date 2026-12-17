import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDragScroll } from '../src/hooks/useDragScroll';
import { useScrollKeep } from '../src/hooks/useScrollKeep';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

afterEach(() => vi.unstubAllGlobals());

describe('useScrollKeep: a list left for a moment is found again where it was', () => {
  /** A scroller the hook is handed, and the hook's two calls. */
  function kept(at: number) {
    const scroller = { current: { scrollTop: at } };
    let drawn = 'artifacts';
    let keep: ReturnType<typeof useScrollKeep> | undefined;
    function Probe() {
      keep = useScrollKeep(scroller, drawn);
      return null;
    }
    const m = new Mounted(() => <Probe />, { effects: true });
    const draw = (what: string): void => {
      drawn = what;
      m.render();
    };
    if (keep === undefined) throw new Error('not drawn');
    return { el: scroller.current, keep, draw };
  }

  it('shows what comes next from its top', () => {
    const { el, keep } = kept(340);
    keep.leave();
    expect(el.scrollTop).toBe(0);
  });

  it('gives the place back once what was left is drawn again — not before, where the other list would cut it short', () => {
    const { el, keep, draw } = kept(340);
    keep.leave();
    draw('sessions');
    el.scrollTop = 25;
    keep.back();
    expect(el.scrollTop).toBe(25);
    draw('artifacts');
    expect(el.scrollTop).toBe(340);
  });

  it('gives it back once: the next change of tab leaves the list where it is', () => {
    const { el, keep, draw } = kept(340);
    keep.leave();
    draw('sessions');
    keep.back();
    draw('artifacts');
    el.scrollTop = 10;
    draw('usage');
    expect(el.scrollTop).toBe(10);
  });

  it('moves nothing on a change of tab nobody asked a place back for', () => {
    const { el, draw } = kept(120);
    draw('sessions');
    expect(el.scrollTop).toBe(120);
  });
});

describe('useDragScroll: the list scrolls under what is carried near its edge', () => {
  /** A list in a scroller 400 high, the pointer carried to `y` — and whether the list's section has left the screen. */
  function scrolling(y: number, left: boolean) {
    const scroller = { scrollTop: 100, getBoundingClientRect: () => ({ top: 0, bottom: 400 }) };
    const list = { closest: (sel: string) => (sel === '.body' ? scroller : sel === '.pane-left' && left ? {} : null) };
    const heard: Record<string, (e: { clientY: number }) => void> = {};
    let frame: (() => void) | undefined;
    vi.stubGlobal('document', { addEventListener: (k: string, fn: (e: { clientY: number }) => void) => void (heard[k] = fn), removeEventListener: () => undefined });
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
      frame = fn;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    function Probe() {
      useDragScroll({ current: list as unknown as HTMLElement }, true);
      return null;
    }
    new Mounted(() => <Probe />, { effects: true });
    heard['dragover']?.({ clientY: y });
    frame?.();
    return scroller;
  }

  it('scrolls down when the pointer nears the bottom edge, up near the top', () => {
    expect(scrolling(395, false).scrollTop).toBeGreaterThan(100);
    expect(scrolling(5, false).scrollTop).toBeLessThan(100);
    expect(scrolling(200, false).scrollTop).toBe(100);
  });

  it('leaves the scroller alone once its section has left the screen: the list now in front shares it, and scrolls it', () => {
    expect(scrolling(395, true).scrollTop).toBe(100);
  });
});
