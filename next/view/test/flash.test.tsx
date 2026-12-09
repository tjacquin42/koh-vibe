import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFlash } from '../src/hooks/useFlash';
import { useNotices } from '../src/hooks/useNotices';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Lets `ms` go by, then draws again: the renderer does not redraw on a timer. */
const wait = (m: Mounted, ms: number): void => {
  vi.advanceTimersByTime(ms);
  m.render();
};

describe('useFlash', () => {
  const mount = () => {
    let flash: (v: string) => void = () => undefined;
    let clear: () => void = () => undefined;
    function Probe() {
      const [value, f, c] = useFlash<string>(1_000);
      flash = f;
      clear = c;
      return <p>{value ?? 'none'}</p>;
    }
    const m = new Mounted(() => <Probe />);
    return { m, flash: (v: string) => { flash(v); m.render(); }, clear: () => { clear(); m.render(); } };
  };

  it('shows what it is given, then lets it go', () => {
    const { m, flash } = mount();
    expect(m.text()).toBe('none');
    flash('landed');
    expect(m.text()).toBe('landed');
    wait(m, 999);
    expect(m.text()).toBe('landed');
    wait(m, 1);
    expect(m.text()).toBe('none');
  });

  it('takes it away at once when cleared — a toast closed by hand', () => {
    const { m, flash, clear } = mount();
    flash('first');
    wait(m, 600);
    clear();
    expect(m.text()).toBe('none');
    // And shows the next one its whole moment.
    flash('second');
    wait(m, 999);
    expect(m.text()).toBe('second');
  });

  it('starts the moment over when flashed again: the first one’s clock does not cut the second short', () => {
    const { m, flash } = mount();
    flash('first');
    wait(m, 800);
    flash('second');
    wait(m, 800);
    expect(m.text()).toBe('second');
    wait(m, 200);
    expect(m.text()).toBe('none');
  });
});

describe('useNotices', () => {
  const mount = () => {
    let api: ReturnType<typeof useNotices<string>> | undefined;
    function Probe() {
      api = useNotices<string>(8_000);
      return <p>{[...api.notices].map(([k, v]) => `${k}=${v}`).join(' ') || 'none'}</p>;
    }
    const m = new Mounted(() => <Probe />);
    const act = (f: (a: NonNullable<typeof api>) => void): void => {
      if (api === undefined) throw new Error('not drawn');
      f(api);
      m.render();
    };
    return { m, act };
  };

  it('keeps a notice for its time, then drops it', () => {
    const { m, act } = mount();
    act((a) => a.show('s1', 'busy'));
    expect(m.text()).toBe('s1=busy');
    wait(m, 8_000);
    expect(m.text()).toBe('none');
  });

  it('gives a second notice for the same key its own full time — the first one’s timeout must not wipe it early', () => {
    const { m, act } = mount();
    act((a) => a.show('s1', 'first'));
    wait(m, 7_000);
    act((a) => a.show('s1', 'second'));
    wait(m, 2_000);
    expect(m.text()).toBe('s1=second');
    wait(m, 6_000);
    expect(m.text()).toBe('none');
  });

  it('keeps the others when one goes, and drops one at once when cleared', () => {
    const { m, act } = mount();
    act((a) => a.show('s1', 'a'));
    act((a) => a.show('s2', 'b'));
    act((a) => a.clear('s1'));
    expect(m.text()).toBe('s2=b');
    wait(m, 8_000);
    expect(m.text()).toBe('none');
  });
});
