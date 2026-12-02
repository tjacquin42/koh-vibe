import { describe, expect, it, vi } from 'vitest';
import type { ViewMessage } from '../../src/shared/protocol';
import type { ViewCtx } from '../src/context';
import { translator } from '../src/i18n';
import { DEFAULT_UI, type UiState } from '../src/ui-state';
import { SidebarPage } from '../src/views/SidebarPage';
import { Mounted, type HostNode } from './mini';
import { testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

/** The sidebar over the sample, with its state kept here as the app would keep it. */
function sidebar(over: Partial<ViewCtx> = {}) {
  const posted: ViewMessage[] = [];
  const ctx = testCtx({ bridge: { inEditor: false, post: (m) => void posted.push(m), listen: () => () => undefined, load: () => undefined, save: () => undefined }, ...over });
  let ui: UiState = DEFAULT_UI;
  const m = new Mounted(() => <SidebarPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} />);
  return { ctx, m, posted, ui: () => ui };
}
const tab = (m: Mounted, id: string): HostNode => m.find((n) => n.props['data-flip'] === `tab:${id}`);
const tabs = (m: Mounted): HostNode[] => m.all((n) => n.props['role'] === 'tab');

describe('the sidebar page', () => {
  it('shows the tabs in the order kept, the first one selected, and a panel for what is selected', () => {
    const { m } = sidebar();
    expect(tabs(m).map((n) => String(n.props['data-flip']))).toEqual(DEFAULT_UI.tabOrder.map((id) => `tab:${id}`));
    expect(tab(m, 'sessions').props['aria-selected']).toBe(true);
    expect(m.find((n) => n.props['role'] === 'tabpanel').props['id']).toBe('panel');
  });

  it('keeps the tab chosen at a click, and brings the next section in beside the one left', () => {
    const { m, ui } = sidebar();
    m.click(tab(m, 'artifacts'));
    expect(ui().tab).toBe('artifacts');
    // The one left stays (hidden once out of sight) while the new one comes in: two sections drawn.
    expect(m.all((n) => String(n.props['className']).split(' ')[0] === 'pane')).toHaveLength(2);
  });

  it('goes back to a tab before the one in front just as well', () => {
    const { m, ui } = sidebar();
    m.click(tab(m, 'usage'));
    m.click(tab(m, 'sessions'));
    expect(ui().tab).toBe('sessions');
  });

  it('starts a conversation from the header, busy until the host has built it', () => {
    const tracked: [string, number | undefined][] = [];
    const track: ViewCtx['track'] = (key, p, hold) => {
      tracked.push([key, hold]);
      return p;
    };
    const { ctx, m } = sidebar({ track });
    m.click(m.button(t('action.newSession')));
    expect(ctx.acted).toEqual([{ kind: 'session.new' }]);
    expect(tracked).toEqual([['new:', 4_000]]);
  });

  it('opens the cockpit from the header', () => {
    const { m, posted } = sidebar();
    m.click(m.button(t('action.cockpit')));
    expect(posted).toEqual([{ type: 'openCockpit' }]);
  });

  it('puts the settings in place of the search and the tabs, and takes them away again', () => {
    const { m } = sidebar();
    m.click(m.button(t('action.settings')));
    expect(m.text()).toContain(t('settings.title'));
    expect(tabs(m)).toHaveLength(0);
    expect(m.all((n) => n.tag === 'input' && n.props['type'] === 'search')).toHaveLength(0);
    m.click(m.button(t('settings.close')));
    expect(tabs(m)).toHaveLength(DEFAULT_UI.tabOrder.length);
  });

  it('shows what a search finds in place of the tabs, and the tabs again when it is emptied', () => {
    const { m } = sidebar();
    const box = (): HostNode => m.find((n) => n.tag === 'input');
    m.fire(box(), 'onChange', { target: { value: 'flaky' } });
    expect(tabs(m)).toHaveLength(0);
    expect(m.text()).toContain('Fix the flaky date test');
    m.fire(box(), 'onChange', { target: { value: '' } });
    expect(tabs(m)).toHaveLength(DEFAULT_UI.tabOrder.length);
  });
});
