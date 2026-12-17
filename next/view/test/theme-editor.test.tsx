import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '../../src/shared/actions';
import { DEFAULT_TUNE, type ThemeState, type ThemeTune } from '../../src/shared/theme';
import { translator } from '../src/i18n';
import { previewTheme } from '../src/lib/theme';
import { ThemeEditor } from '../src/components/organisms/ThemeEditor';
import { sampleSnapshot } from '../src/fixture';
import { Mounted, type HostNode } from './mini';
import { NOW, testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));
// The page's root element is not here: what the editor shows live is what it asks of lib/theme.
vi.mock('../src/lib/theme', () => ({ previewTheme: vi.fn(), showStoredTheme: vi.fn() }));

const t = translator('en');
const koh = (over: Partial<ThemeTune> = {}): ThemeTune => ({ ...DEFAULT_TUNE, ground: 'koh', ...over });
const empty = [null, null, null, null] as ThemeState['slots'];

const isThemeSet = (a: unknown): a is Extract<Action, { kind: 'theme.set' }> => typeof a === 'object' && a !== null && 'kind' in a && a.kind === 'theme.set';

function editor(theme: ThemeState) {
  const ctx = testCtx({ snapshot: { ...sampleSnapshot(NOW), theme } });
  const m = new Mounted(() => <ThemeEditor ctx={ctx} />);
  /** What was asked of the host, as the tunings it was asked to keep. */
  const saved = (): ThemeState[] => ctx.acted.filter(isThemeSet).map((a) => a.theme);
  return { ctx, m, saved };
}
const pad = (m: Mounted): HostNode => m.find((n) => n.props['role'] === 'slider');
const key = (m: Mounted, k: string, shiftKey = false): void => m.fire(pad(m), 'onKeyDown', { key: k, shiftKey, preventDefault: vi.fn() });
const ranges = (m: Mounted): HostNode[] => m.all((n) => n.tag === 'input' && n.props['type'] === 'range');
const textOf = (n: HostNode): string => n.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('').trim();
const button = (m: Mounted, name: string): HostNode => m.find((n) => n.tag === 'button' && (textOf(n) === name || n.props['aria-label'] === name));

beforeEach(() => vi.mocked(previewTheme).mockClear());

describe('the colour pad', () => {
  it('moves with the arrows, five at a time and fifteen with Shift, within its ends — shown live, written when the key is let go', () => {
    const { m, saved } = editor({ current: koh({ hue: 175 }), slots: empty });
    key(m, 'ArrowRight');
    expect(pad(m).props['aria-valuenow']).toBe(180);
    key(m, 'ArrowRight');
    expect(pad(m).props['aria-valuenow']).toBe(180);
    key(m, 'ArrowLeft', true);
    expect(pad(m).props['aria-valuenow']).toBe(165);
    expect(vi.mocked(previewTheme).mock.calls.at(-1)?.[0]).toMatchObject({ hue: 165 });
    expect(saved()).toEqual([]);
    m.fire(pad(m), 'onKeyUp', { key: 'ArrowLeft' });
    expect(saved().map((s) => s.current.hue)).toEqual([165]);
  });

  it('raises and lowers the intensity with the up and down arrows, between none and twice the colours', () => {
    const { m } = editor({ current: koh({ saturation: 198 }), slots: empty });
    key(m, 'ArrowUp');
    expect(pad(m).props['aria-valuetext']).toContain('200 %');
    key(m, 'ArrowDown', true);
    expect(pad(m).props['aria-valuetext']).toContain('185 %');
  });

  it('leaves every other key alone, and a key let go that is no arrow writes nothing', () => {
    const { m, saved } = editor({ current: koh(), slots: empty });
    const e = { key: 'a', shiftKey: false, preventDefault: vi.fn() };
    m.fire(pad(m), 'onKeyDown', e);
    m.fire(pad(m), 'onKeyUp', { key: 'a' });
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it('writes nothing when what was moved comes back to where it was — and gives the live view up', () => {
    const { m, saved } = editor({ current: koh({ hue: 0 }), slots: empty });
    key(m, 'ArrowRight');
    key(m, 'ArrowLeft');
    m.fire(pad(m), 'onKeyUp', { key: 'ArrowLeft' });
    expect(saved()).toEqual([]);
    expect(vi.mocked(previewTheme).mock.calls.at(-1)?.[0]).toBeUndefined();
  });

  it('goes back to the theme’s own colour at a double-click, keeping the rest of the tuning', () => {
    const { m, saved } = editor({ current: koh({ hue: 90, saturation: 140, brightness: 80 }), slots: empty });
    m.fire(pad(m), 'onDoubleClick');
    expect(saved().map((s) => s.current)).toEqual([koh({ hue: 0, saturation: 100, brightness: 80 })]);
  });

  it('is out of use with the editor’s own background: nothing moves, nothing is asked', () => {
    const { m, saved } = editor({ current: { ...DEFAULT_TUNE, ground: 'ide' }, slots: empty });
    expect(pad(m).props['aria-disabled']).toBe(true);
    expect(pad(m).props['tabIndex']).toBe(-1);
    key(m, 'ArrowRight');
    expect(pad(m).props['onDoubleClick']).toBeUndefined();
    expect(pad(m).props['aria-valuenow']).toBe(0);
    expect(saved()).toEqual([]);
  });
});

describe('the brightness and the grain', () => {
  it('writes the brightness once, when the slider is let go', () => {
    const { m, saved } = editor({ current: koh(), slots: empty });
    const [brightness] = ranges(m);
    m.fire(brightness!, 'onChange', { target: { value: '70' } });
    expect(saved()).toEqual([]);
    m.fire(ranges(m)[0]!, 'onPointerUp');
    m.fire(ranges(m)[0]!, 'onBlur');
    expect(saved().map((s) => s.current.brightness)).toEqual([70]);
  });

  it('goes back to full at a double-click', () => {
    const { m, saved } = editor({ current: koh({ brightness: 60 }), slots: empty });
    m.fire(ranges(m)[0]!, 'onDoubleClick');
    expect(saved().map((s) => s.current.brightness)).toEqual([DEFAULT_TUNE.brightness]);
  });

  it('shows the strength of the grain only once a texture is on', () => {
    expect(ranges(editor({ current: koh(), slots: empty }).m)).toHaveLength(1);
    expect(ranges(editor({ current: koh({ textures: ['lines'], grain: 30 }), slots: empty }).m)).toHaveLength(2);
  });
});

describe('the textures', () => {
  it('starts the strength at two fifths with the first one picked, and keeps it for the next ones', () => {
    const { m, saved } = editor({ current: koh(), slots: empty });
    m.click(button(m, t('theme.texture.lines')));
    expect(saved().map((s) => [s.current.textures, s.current.grain])).toEqual([[['lines'], 40]]);
    m.click(button(m, t('theme.texture.grain')));
    // Two quick clicks both count, in the order the textures are listed.
    expect(saved().at(-1)?.current.textures).toEqual(['grain', 'lines']);
  });

  it('takes one off at a second click, and leaves the strength as it is', () => {
    const { m, saved } = editor({ current: koh({ textures: ['grain', 'dots'], grain: 25 }), slots: empty });
    expect(button(m, t('theme.texture.dots')).props['aria-pressed']).toBe(true);
    m.click(button(m, t('theme.texture.dots')));
    expect(saved().map((s) => [s.current.textures, s.current.grain])).toEqual([[['grain'], 25]]);
  });
});

describe('the kept tunings', () => {
  const other = koh({ hue: 60 });

  it('keeps the tuning on view in a slot, and leaves the others', () => {
    const { m, saved } = editor({ current: koh({ hue: 20 }), slots: [null, other, null, null] });
    m.click(button(m, t('theme.saveIn', { n: 1 })));
    expect(saved().map((s) => s.slots)).toEqual([[koh({ hue: 20 }), other, null, null]]);
  });

  it('puts a kept one on, and offers nothing for an empty slot', () => {
    const { m, saved } = editor({ current: koh({ hue: 20 }), slots: [null, other, null, null] });
    expect(button(m, t('theme.emptySlot', { n: 1 })).props['disabled']).toBe(true);
    m.click(button(m, t('theme.apply', { n: 2 })));
    expect(saved().map((s) => s.current)).toEqual([other]);
  });

  it('marks the slot that holds what is on view', () => {
    const { m } = editor({ current: other, slots: [null, other, null, null] });
    expect(button(m, t('theme.apply', { n: 2 })).props['aria-pressed']).toBe(true);
  });

  it('goes back to the original colours, and offers it only when something changed', () => {
    const changed = editor({ current: koh({ hue: 20 }), slots: empty });
    changed.m.click(button(changed.m, t('theme.reset')));
    expect(changed.saved().map((s) => s.current)).toEqual([DEFAULT_TUNE]);
    expect(button(editor({ current: DEFAULT_TUNE, slots: empty }).m, t('theme.reset')).props['disabled']).toBe(true);
  });
});

describe('the background', () => {
  it('wears Koh-Vibe’s colours on the editor’s code background too, or gives it its own back', () => {
    const toKoh = editor({ current: { ...DEFAULT_TUNE, ground: 'ide' }, slots: empty });
    toKoh.m.click(button(toKoh.m, t('theme.ground.koh')));
    expect(toKoh.saved().map((s) => s.current.ground)).toEqual(['koh']);
    expect(toKoh.ctx.acted.at(-1)).toEqual({ kind: 'theme.ide', mode: 'adapt' });
    const toIde = editor({ current: koh(), slots: empty });
    toIde.m.click(button(toIde.m, t('theme.ground.ide')));
    expect(toIde.ctx.acted.at(-1)).toEqual({ kind: 'theme.ide', mode: 'restore' });
  });
});
