import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePeekGroup, type PeekGroup } from '../src/hooks/usePeekGroup';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function mount() {
  let group: PeekGroup | undefined;
  function Probe() {
    group = usePeekGroup();
    return <p>{`open=${group.state.open ?? '-'} leaving=${group.state.leaving ?? '-'}`}</p>;
  }
  const m = new Mounted(() => <Probe />);
  const act = (f: (g: PeekGroup) => void): void => {
    if (group === undefined) throw new Error('not drawn');
    f(group);
    m.render();
  };
  const wait = (ms: number): void => {
    vi.advanceTimersByTime(ms);
    m.render();
  };
  return { m, act, wait };
}

describe('the sidebar’s three counts share one bubble (21/11)', () => {
  it('opens a bubble only after a short pause on its count — a pointer crossing it by chance opens nothing', () => {
    const { m, act, wait } = mount();
    act((g) => g.enter('wait', true));
    wait(349);
    expect(m.text()).toBe('open=- leaving=-');
    wait(1);
    expect(m.text()).toBe('open=wait leaving=-');
  });

  it('opens nothing for a count with nothing to show', () => {
    const { m, act, wait } = mount();
    act((g) => g.enter('done', false));
    wait(1_000);
    expect(m.text()).toBe('open=- leaving=-');
  });

  it('opens a press at once, and a second press on the same count leaves it open', () => {
    const { m, act } = mount();
    act((g) => g.press('run'));
    expect(m.text()).toBe('open=run leaving=-');
    act((g) => g.press('run'));
    expect(m.text()).toBe('open=run leaving=-');
  });

  it('goes from one count to the next at once while a bubble is out — and the first is gone at once, without a fade', () => {
    const { m, act } = mount();
    act((g) => g.press('wait'));
    act((g) => g.enter('done', true));
    expect(m.text()).toBe('open=done leaving=-');
  });

  it('fades out after the pointer has left every count and the bubble, then is gone', () => {
    const { m, act, wait } = mount();
    act((g) => g.press('wait'));
    act((g) => g.leave());
    wait(219);
    expect(m.text()).toBe('open=wait leaving=-');
    wait(1);
    expect(m.text()).toBe('open=- leaving=wait');
    wait(159);
    expect(m.text()).toBe('open=- leaving=wait');
    wait(1);
    expect(m.text()).toBe('open=- leaving=-');
  });

  it('stays open when the pointer comes back within the crossing time', () => {
    const { m, act, wait } = mount();
    act((g) => g.press('wait'));
    act((g) => g.leave());
    wait(100);
    act((g) => g.enter('wait', true));
    wait(1_000);
    expect(m.text()).toBe('open=wait leaving=-');
  });

  it('opens the next count at once while the last bubble is still fading', () => {
    const { m, act, wait } = mount();
    act((g) => g.press('wait'));
    act((g) => g.close());
    wait(50);
    expect(m.text()).toBe('open=- leaving=wait');
    act((g) => g.enter('run', true));
    expect(m.text()).toBe('open=run leaving=-');
    // The fade of the one before must not take the new bubble with it.
    wait(1_000);
    expect(m.text()).toBe('open=run leaving=-');
  });

  it('cancels a pause that has not run out when the pointer leaves', () => {
    const { m, act, wait } = mount();
    act((g) => g.enter('wait', true));
    wait(200);
    act((g) => g.leave());
    wait(1_000);
    expect(m.text()).toBe('open=- leaving=-');
  });
});
