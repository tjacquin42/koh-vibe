import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewMessage } from '../../src/shared/protocol';
import { translator } from '../src/i18n';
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

/** The page's keys are listened for on `document`: here a bare target, pressed by hand. */
let doc: EventTarget;
beforeEach(() => {
  doc = new EventTarget();
  vi.stubGlobal('document', doc);
  // What the sidebar's other effects ask of the window, and no more.
  vi.stubGlobal('window', { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined, setTimeout: () => 0, clearTimeout: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined });
});
afterEach(() => vi.unstubAllGlobals());

function press(key: string, code = `Key${key.toUpperCase()}`): void {
  doc.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, code, metaKey: false, ctrlKey: false, altKey: false, repeat: false }));
}

const tipOf = (n: HostNode): unknown => n.props['data-tip'];

function sidebar() {
  const posted: ViewMessage[] = [];
  const ctx = testCtx({ bridge: { inEditor: false, post: (m) => void posted.push(m), listen: () => () => undefined, load: () => undefined, save: () => undefined } });
  let ui: UiState = DEFAULT_UI;
  const m = new Mounted(() => <SidebarPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} />, { effects: true });
  return { ctx, m, posted, ui: () => ui };
}

describe('the sidebar’s shortcuts, shown in brackets', () => {
  it('names the header’s keys in its tooltips', () => {
    const { m } = sidebar();
    expect(tipOf(m.button(t('action.newSession')))).toBe(`${t('action.newSession')} (N)`);
    expect(tipOf(m.button(t('settings.title')))).toBe(`${t('settings.title')} (,)`);
    expect(tipOf(m.button(t('action.cockpit')))).toBe(`${t('action.cockpit')} (C)`);
  });

  it('numbers the tabs in the order they stand', () => {
    const { m } = sidebar();
    const tips = m.all((n) => n.props['role'] === 'tab').map(tipOf);
    expect(tips).toEqual(DEFAULT_UI.tabOrder.map((id, i) => `${t(`tab.${id}`)} (${i + 1})`));
  });

  it('says the search’s key in its placeholder', () => {
    const { m } = sidebar();
    expect(m.find((n) => n.tag === 'input' && n.props['type'] === 'search').props['placeholder']).toBe(`${t('search.placeholder')} (/)`);
  });

  it('starts a conversation on N, opens the cockpit on C', () => {
    const { ctx, posted } = sidebar();
    press('n');
    press('c');
    expect(ctx.acted).toEqual([{ kind: 'session.new' }]);
    expect(posted).toContainEqual({ type: 'openCockpit' });
  });

  it('goes to a tab by its number', () => {
    const { m, ui } = sidebar();
    press('&', 'Digit3');
    m.render();
    expect(ui().tab).toBe(DEFAULT_UI.tabOrder[2]);
  });

  it('opens the settings on the comma, and closes them on it or on Escape', () => {
    const { m } = sidebar();
    press(',', 'Comma');
    m.render();
    const close = m.button(t('settings.close'));
    expect(tipOf(close)).toBe(`${t('settings.close')} (Esc)`);
    press('Escape', 'Escape');
    m.render();
    expect(m.all((n) => n.props['aria-label'] === t('settings.close'))).toHaveLength(0);
    press(',', 'Comma');
    m.render();
    press(',', 'Comma');
    m.render();
    expect(m.all((n) => n.props['aria-label'] === t('settings.close'))).toHaveLength(0);
  });
});

describe('the keys of a tab, live only while it is in front', () => {
  const withTidy = () => ({ ...testCtx().snapshot, tidy: { ask: false, rules: [] } });

  it('folds and unfolds every artifact section on - and +, and tidies on T', () => {
    const calls: boolean[] = [];
    const ctx = testCtx({ snapshot: withTidy(), setFolded: (_keys, on) => void calls.push(on) });
    const m = new Mounted(() => <ArtifactsTab ctx={ctx} front />, { effects: true });
    expect(tipOf(m.button(t('action.foldAll')))).toBe(`${t('action.foldAll')} (-)`);
    expect(tipOf(m.button(t('action.unfoldAll')))).toBe(`${t('action.unfoldAll')} (+)`);
    expect(tipOf(m.button(t('tidy.button')))).toBe(`${t('tidy.button')} (T)`);
    press('-', 'Minus');
    expect(calls).toEqual([true, false]);
    press('=', 'Equal');
    expect(calls).toEqual([true, false, false, true]);
    press('t');
    expect(ctx.acted).toEqual([{ kind: 'artifact.tidy' }]);
  });

  it('leaves the keys to the tab in front when it is not', () => {
    const calls: boolean[] = [];
    const ctx = testCtx({ snapshot: withTidy(), setFolded: (_keys, on) => void calls.push(on) });
    new Mounted(() => <ArtifactsTab ctx={ctx} front={false} />, { effects: true });
    press('-', 'Minus');
    press('t');
    expect(calls).toEqual([]);
    expect(ctx.acted).toEqual([]);
  });

  it('folds and unfolds every process section on - and +', () => {
    const calls: boolean[] = [];
    const m = new Mounted(() => <ProcessesTab ctx={testCtx({ setFolded: (_keys, on) => void calls.push(on) })} front />, { effects: true });
    expect(tipOf(m.button(t('action.foldAll')))).toBe(`${t('action.foldAll')} (-)`);
    press('-', 'Minus');
    press('+', 'Equal');
    expect(calls).toEqual([true, false]);
  });

  it('reads the routines again on R', () => {
    const ctx = testCtx();
    const m = new Mounted(() => <RoutinesTab ctx={ctx} front />, { effects: true });
    expect(tipOf(m.button(t('cloud.refresh')))).toBe(`${t('cloud.refresh')} (R)`);
    press('r');
    expect(ctx.acted).toEqual([{ kind: 'cloud.refresh', what: 'routines' }]);
  });
});

describe('the cockpit’s shortcuts', () => {
  function cockpit(sheet?: string) {
    const ctx = testCtx({ snapshot: { ...testCtx().snapshot } });
    let ui: UiState = DEFAULT_UI;
    let shown = sheet;
    const m = new Mounted(() => <CockpitPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} sheet={shown} onSheet={(id) => void (shown = id)} />, {
      effects: true,
    });
    return { m, ui: () => ui, sheet: () => shown };
  }

  it('numbers its views and goes to one by its number', () => {
    const { m, ui } = cockpit();
    expect(m.all((n) => n.props['role'] === 'tab').map(tipOf)).toEqual(DEFAULT_UI.viewOrder.map((v, i) => `${t(`cockpit.view.${v}`)} (${i + 1})`));
    press('é', 'Digit2');
    m.render();
    expect(ui().cockpit.view).toBe(DEFAULT_UI.viewOrder[1]);
  });

  it('closes a conversation’s sheet on Escape', () => {
    const id = testCtx().snapshot.sessions[0]?.id ?? '';
    const { sheet } = cockpit(id);
    press('Escape', 'Escape');
    expect(sheet()).toBeUndefined();
  });
});
