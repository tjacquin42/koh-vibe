import { describe, expect, it, vi } from 'vitest';
import { usePanes } from '../src/hooks/usePanes';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

type Tab = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

/** The sections of a view, drawn with no animation (and no DOM): a change leaves the old one hidden at once. */
function mount(first: Tab) {
  let selected: Tab = first;
  let api: ReturnType<typeof usePanes<Tab>> | undefined;
  function Probe() {
    api = usePanes(selected, false);
    return <p>{api.panes.map((p) => `${p.key}${api?.hidden(p) === true ? '(hidden)' : ''}`).join(' ')}</p>;
  }
  const m = new Mounted(() => <Probe />, { effects: true });
  const now = (): NonNullable<typeof api> => {
    if (api === undefined) throw new Error('not drawn');
    return api;
  };
  return {
    m,
    now,
    go: (to: Tab): void => {
      now().go(to, 1);
      selected = to;
      m.render();
    },
    changeFromElsewhere: (to: Tab): void => {
      selected = to;
      m.render();
    },
  };
}

describe('the sections of a view after a change (21/11)', () => {
  it('draws the section shown, alone, to begin with', () => {
    expect(mount('a').m.text()).toBe('a');
  });

  it('keeps the section just left, and says it is hidden once it is out — it stays mounted for the next swipe, but draws nothing', () => {
    const { m, go } = mount('a');
    go('b');
    expect(m.text()).toBe('a(hidden) b');
  });

  it('keeps no more than three sections left behind the current one', () => {
    const { m, go } = mount('a');
    for (const tab of ['b', 'c', 'd', 'e', 'f'] as const) go(tab);
    expect(m.text()).toBe('c(hidden) d(hidden) e(hidden) f');
  });

  it('never calls the section in front hidden, and gives a section shown again a new drawing', () => {
    const { m, now, go } = mount('a');
    const first = now().panes[0];
    go('b');
    go('a');
    expect(m.text()).toBe('a(hidden) b(hidden) a');
    expect(now().panes.at(-1)?.id).not.toBe(first?.id);
  });

  it('draws one section only when the change came from elsewhere — a reload, the host: nothing to push from', () => {
    const { m, changeFromElsewhere } = mount('a');
    changeFromElsewhere('c');
    expect(m.text()).toBe('c');
  });
});
