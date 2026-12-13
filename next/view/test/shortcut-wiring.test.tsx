import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewMessage } from '../../src/shared/protocol';
import { translator } from '../src/i18n';
import { emitShortcut } from '../src/lib/shortcuts';
import { DEFAULT_UI, type UiState } from '../src/ui-state';
import { ArtifactsTab } from '../src/views/Artifacts';
import { CockpitPage } from '../src/views/CockpitPage';
import { ProcessesTab } from '../src/views/Processes';
import { RoutinesTab } from '../src/views/Routines';
import { SidebarPage } from '../src/views/SidebarPage';
import { Mounted, type HostNode } from './mini';
import { testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

/** Every page drawn here, taken down after each test: the keys go to whoever listens (lib/shortcuts.ts). */
const drawn: Mounted[] = [];
function mount(root: () => unknown): Mounted {
  const m = new Mounted(root, { effects: true });
  drawn.push(m);
  return m;
}
beforeEach(() => {
  // A Mac: the keys are said with ⌘.
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
  // The settings paint the theme on the page's root as they close (lib/theme.ts).
  vi.stubGlobal('document', Object.assign(new EventTarget(), { documentElement: { dataset: {}, style: { setProperty: () => undefined, removeProperty: () => undefined } } }));
  // What the pages' other effects ask of the document and the window, and no more.
  vi.stubGlobal('window', { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined, setTimeout: () => 0, clearTimeout: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined });
});
afterEach(() => {
  for (const m of drawn.splice(0)) m.unmount();
  vi.unstubAllGlobals();
});

/** A key as the editor sends it (host/shortcuts.ts), or Escape as the page reads it. */
const press = (key: string): boolean => emitShortcut(key);

const tipOf = (n: HostNode): unknown => n.props['data-tip'];

function sidebar() {
  const posted: ViewMessage[] = [];
  const ctx = testCtx({ bridge: { inEditor: false, post: (m) => void posted.push(m), listen: () => () => undefined, load: () => undefined, save: () => undefined } });
  let ui: UiState = DEFAULT_UI;
  const m = mount(() => <SidebarPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} />);
  return { ctx, m, posted, ui: () => ui };
}

describe('the sidebar’s shortcuts, shown in brackets', () => {
  it('names the header’s keys in its tooltips', () => {
    const { m } = sidebar();
    expect(tipOf(m.button(t('action.newSession')))).toBe(`${t('action.newSession')} (⌘N)`);
    expect(tipOf(m.button(t('settings.title')))).toBe(`${t('settings.title')} (⌘,)`);
    expect(tipOf(m.button(t('action.cockpit')))).toBe(`${t('action.cockpit')} (⌘O)`);
  });

  it('numbers the tabs in the order they stand', () => {
    const { m } = sidebar();
    const tips = m.all((n) => n.props['role'] === 'tab').map(tipOf);
    expect(tips).toEqual(DEFAULT_UI.tabOrder.map((id, i) => `${t(`tab.${id}`)} (⌘${i + 1})`));
  });

  it('says the search’s key in its placeholder', () => {
    const { m } = sidebar();
    expect(m.find((n) => n.tag === 'input' && n.props['type'] === 'search').props['placeholder']).toBe(`${t('search.placeholder')} (⌘F)`);
  });

  it('starts a conversation on ⌘N, opens the cockpit on ⌘O', () => {
    const { ctx, posted } = sidebar();
    press('N');
    press('O');
    expect(ctx.acted).toEqual([{ kind: 'session.new' }]);
    expect(posted).toContainEqual({ type: 'openCockpit' });
  });

  it('goes to a tab by its number', () => {
    const { m, ui } = sidebar();
    press('3');
    m.render();
    expect(ui().tab).toBe(DEFAULT_UI.tabOrder[2]);
  });

  it('opens the settings on the comma, and closes them on it or on Escape', () => {
    const { m } = sidebar();
    press(',');
    m.render();
    const close = m.button(t('settings.close'));
    expect(tipOf(close)).toBe(`${t('settings.close')} (Esc)`);
    press('Escape');
    m.render();
    expect(m.all((n) => n.props['aria-label'] === t('settings.close'))).toHaveLength(0);
    press(',');
    m.render();
    press(',');
    m.render();
    expect(m.all((n) => n.props['aria-label'] === t('settings.close'))).toHaveLength(0);
  });
});

describe('the keys of a tab, live only while it is in front', () => {
  const withTidy = () => ({ ...testCtx().snapshot, tidy: { ask: false, rules: [] } });

  it('folds and unfolds every artifact section on ⌘- and ⌘+, and tidies on ⌘T', () => {
    const calls: boolean[] = [];
    const ctx = testCtx({ snapshot: withTidy(), setFolded: (_keys, on) => void calls.push(on) });
    const m = mount(() => <ArtifactsTab ctx={ctx} front />);
    expect(tipOf(m.button(t('action.foldAll')))).toBe(`${t('action.foldAll')} (⌘-)`);
    expect(tipOf(m.button(t('action.unfoldAll')))).toBe(`${t('action.unfoldAll')} (⌘+)`);
    expect(tipOf(m.button(t('tidy.button')))).toBe(`${t('tidy.button')} (⌘T)`);
    press('-');
    expect(calls).toEqual([true, false]);
    press('+');
    expect(calls).toEqual([true, false, false, true]);
    press('T');
    expect(ctx.acted).toEqual([{ kind: 'artifact.tidy' }]);
  });

  it('leaves the keys to the tab in front when it is not', () => {
    const calls: boolean[] = [];
    const ctx = testCtx({ snapshot: withTidy(), setFolded: (_keys, on) => void calls.push(on) });
    mount(() => <ArtifactsTab ctx={ctx} front={false} />);
    press('-');
    press('T');
    expect(calls).toEqual([]);
    expect(ctx.acted).toEqual([]);
  });

  it('folds and unfolds every process section on ⌘- and ⌘+', () => {
    const calls: boolean[] = [];
    const m = mount(() => <ProcessesTab ctx={testCtx({ setFolded: (_keys, on) => void calls.push(on) })} front />);
    expect(tipOf(m.button(t('action.foldAll')))).toBe(`${t('action.foldAll')} (⌘-)`);
    press('-');
    press('+');
    expect(calls).toEqual([true, false]);
  });

  it('reads the routines again on ⌘R', () => {
    const ctx = testCtx();
    const m = mount(() => <RoutinesTab ctx={ctx} front />);
    expect(tipOf(m.button(t('cloud.refresh')))).toBe(`${t('cloud.refresh')} (⌘R)`);
    press('R');
    expect(ctx.acted).toEqual([{ kind: 'cloud.refresh', what: 'routines' }]);
  });
});

describe('the cockpit’s shortcuts', () => {
  function cockpit(sheet?: string) {
    const ctx = testCtx({ snapshot: { ...testCtx().snapshot } });
    let ui: UiState = DEFAULT_UI;
    let shown = sheet;
    const m = mount(() => <CockpitPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} sheet={shown} onSheet={(id) => void (shown = id)} />);
    return { m, ui: () => ui, sheet: () => shown };
  }

  it('numbers its views and goes to one by its number', () => {
    const { m, ui } = cockpit();
    expect(m.all((n) => n.props['role'] === 'tab').map(tipOf)).toEqual(DEFAULT_UI.viewOrder.map((v, i) => `${t(`cockpit.view.${v}`)} (⌘${i + 1})`));
    press('2');
    m.render();
    expect(ui().cockpit.view).toBe(DEFAULT_UI.viewOrder[1]);
  });

  it('closes a conversation’s sheet on Escape', () => {
    const id = testCtx().snapshot.sessions[0]?.id ?? '';
    const { sheet } = cockpit(id);
    press('Escape');
    expect(sheet()).toBeUndefined();
  });
});
