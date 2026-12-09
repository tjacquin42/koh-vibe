import { describe, expect, it, vi } from 'vitest';
import { SETTING_TOGGLES } from '../../src/shared/actions';
import type { Snapshot } from '../../src/shared/protocol';
import { translator } from '../src/i18n';
import { SettingsPanel } from '../src/views/Settings';
import { sampleSnapshot } from '../src/fixture';
import { Mounted, type HostNode } from './mini';
import { NOW, testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');
const base = (): Snapshot => sampleSnapshot(NOW);

function panel(over: { snapshot?: Snapshot; showUsage?: boolean } = {}) {
  const ctx = testCtx(over.snapshot === undefined ? {} : { snapshot: over.snapshot });
  const calls: string[] = [];
  const m = new Mounted(() => (
    <SettingsPanel
      ctx={ctx}
      onClose={() => calls.push('close')}
      showUsage={over.showUsage ?? true}
      onShowUsage={(on) => calls.push(`showUsage ${on}`)}
      onSort={(s) => calls.push(`sort ${s}`)}
      onArchives={(n) => calls.push(`archives ${n}`)}
    />
  ));
  return { ctx, m, calls };
}
const switchOf = (m: Mounted, id: string): HostNode => m.find((n) => n.props['role'] === 'switch' && n.props['aria-labelledby'] === id);
const volume = (m: Mounted): HostNode => m.find((n) => n.tag === 'input' && n.props['type'] === 'range');
const moveTo = (m: Mounted, v: string): void => m.fire(volume(m), 'onChange', { target: { value: v } });

describe('the settings', () => {
  it('flips each behaviour toggle through the host, to the opposite of what it shows', () => {
    const { ctx, m } = panel();
    for (const key of SETTING_TOGGLES) m.click(switchOf(m, `set-${key}`));
    expect(ctx.acted).toEqual(SETTING_TOGGLES.map((key) => ({ kind: 'setting.toggle', key, on: !ctx.snapshot.settings[key] })));
  });

  it('hands what the view keeps for itself to its page, not to the host', () => {
    const { ctx, m, calls } = panel({ showUsage: true });
    m.click(switchOf(m, 'set-show-usage'));
    m.click(m.button(t('settings.sort.recent')));
    m.click(m.button('20'));
    m.click(m.button(t('settings.close')));
    expect(calls).toEqual(['showUsage false', 'sort recent', 'archives 20', 'close']);
    expect(ctx.acted).toEqual([]);
  });

  it('writes the language, and the tidying question, through the host', () => {
    const { ctx, m } = panel();
    m.click(m.button(t('settings.language.fr')));
    m.click(switchOf(m, 'set-tidy-ask'));
    expect(ctx.acted).toEqual([
      { kind: 'setting.language', choice: 'fr' },
      { kind: 'tidy.settings', ask: false },
    ]);
  });

  it('says nothing about tidying where the host has no tidying agent', () => {
    const { tidy: _tidy, ...rest } = base();
    expect(panel({ snapshot: rest }).m.all((n) => n.props['aria-labelledby'] === 'set-tidy-ask')).toHaveLength(0);
  });

  it('keeps the editor tabs setting out where the editor has none, and writes it where it has', () => {
    const { editorTabs: _tabs, ...without } = base();
    expect(panel({ snapshot: without }).m.text()).not.toContain(t('settings.editorTabs'));
    const { ctx, m } = panel();
    m.click(m.button(t('settings.editorTabs.single')));
    expect(ctx.acted).toEqual([{ kind: 'setting.editorTabs', mode: 'single' }]);
  });

  it('opens artifacts in the browser only, whatever was saved, where the editor has no browser of its own', () => {
    const snapshot: Snapshot = { ...base(), editor: { name: 'Antigravity IDE', integratedBrowser: false }, artifactOpen: 'editor' };
    const { ctx, m } = panel({ snapshot });
    const choice = (label: string): HostNode => m.find((n) => n.props['role'] === 'radio' && textOf(n) === label);
    expect(choice(t('settings.artifactOpen.browser')).props['aria-checked']).toBe(true);
    expect(choice(t('settings.artifactOpen.editor')).props['disabled']).toBe(true);
    expect(m.text()).toContain(t('settings.artifactOpen.none', { app: 'Antigravity IDE' }));
    expect(ctx.acted).toEqual([]);
  });

  it('chooses where artifacts open where the editor has a browser', () => {
    const snapshot: Snapshot = { ...base(), editor: { name: 'Code', integratedBrowser: true }, artifactOpen: 'browser' };
    const { ctx, m } = panel({ snapshot });
    m.click(m.button(t('settings.artifactOpen.editor')));
    expect(ctx.acted).toEqual([{ kind: 'setting.artifactOpen', where: 'editor' }]);
    expect(m.text()).not.toContain(t('settings.artifactOpen.none', { app: 'Code' }));
  });
});

describe('the volume', () => {
  it('starts at what is saved, and follows the slider without writing', () => {
    const { ctx, m } = panel();
    expect(volume(m).props['value']).toBe(60);
    moveTo(m, '80');
    expect(volume(m).props['value']).toBe(80);
    expect(m.text()).toContain('80 %');
    expect(ctx.acted).toEqual([]);
  });

  it('is written once, when the slider is let go — the pointer, the key and the blur of one gesture count for one', () => {
    const { ctx, m } = panel();
    moveTo(m, '80');
    m.fire(volume(m), 'onPointerUp');
    m.fire(volume(m), 'onKeyUp');
    m.fire(volume(m), 'onBlur');
    expect(ctx.acted).toEqual([{ kind: 'setting.volume', percent: 80 }]);
  });

  it('writes nothing when the slider comes back to what is saved', () => {
    const { ctx, m } = panel();
    moveTo(m, '80');
    moveTo(m, '60');
    m.fire(volume(m), 'onPointerUp');
    expect(ctx.acted).toEqual([]);
  });
});

function textOf(n: HostNode): string {
  return n.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('').trim();
}

describe('the settings: the machine’s meters at the foot of the cockpit (09/12)', () => {
  it('shows the switch under « Usage at the bottom », on until it was turned off', () => {
    const on = panel();
    const ids = on.m.all((n) => n.props['role'] === 'switch').map((n) => String(n.props['aria-labelledby']));
    expect(ids.indexOf('set-show-machine')).toBe(ids.indexOf('set-show-usage') + 1);
    expect(switchOf(on.m, 'set-show-machine').props['aria-checked']).toBe(true);
    const off = panel({ snapshot: { ...on.ctx.snapshot, machineInCockpit: false } });
    expect(switchOf(off.m, 'set-show-machine').props['aria-checked']).toBe(false);
  });

  it('turns them off, and on again, for every window: the editor keeps the choice', () => {
    const on = panel();
    on.m.click(switchOf(on.m, 'set-show-machine'));
    expect(on.ctx.acted).toEqual([{ kind: 'setting.machineInCockpit', on: false }]);
    const off = panel({ snapshot: { ...on.ctx.snapshot, machineInCockpit: false } });
    off.m.click(switchOf(off.m, 'set-show-machine'));
    expect(off.ctx.acted).toEqual([{ kind: 'setting.machineInCockpit', on: true }]);
  });
});
