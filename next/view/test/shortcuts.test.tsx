import { afterEach, describe, expect, it, vi } from 'vitest';
import { translator } from '../src/i18n';
import { shortcutOf, tabKey, withKey, type KeyPress } from '../src/lib/shortcuts';
import { useShortcuts } from '../src/hooks/useShortcuts';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const press = (over: Partial<KeyPress>): KeyPress => ({ key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, target: null, ...over });

describe('shortcutOf', () => {
  it('reads a letter whatever its case, as the letter the layout puts there', () => {
    expect(shortcutOf(press({ key: 'n', code: 'KeyN' }))).toBe('N');
    expect(shortcutOf(press({ key: 'N', code: 'KeyN' }))).toBe('N');
    // AZERTY: the key where QWERTY has A.
    expect(shortcutOf(press({ key: 'q', code: 'KeyA' }))).toBe('Q');
  });

  it('reads a digit by its key, with or without Shift — on AZERTY the digits need Shift', () => {
    expect(shortcutOf(press({ key: '&', code: 'Digit1' }))).toBe('1');
    expect(shortcutOf(press({ key: '3', code: 'Digit3' }))).toBe('3');
    expect(shortcutOf(press({ key: '4', code: 'Numpad4' }))).toBe('4');
  });

  it('takes = for +, the same key without Shift', () => {
    expect(shortcutOf(press({ key: '=', code: 'Equal' }))).toBe('+');
    expect(shortcutOf(press({ key: '+', code: 'Equal' }))).toBe('+');
    expect(shortcutOf(press({ key: '-', code: 'Minus' }))).toBe('-');
    expect(shortcutOf(press({ key: '/', code: 'Period' }))).toBe('/');
  });

  it('leaves alone a key held with Cmd, Ctrl or Alt — the editor’s — and a key held down', () => {
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', metaKey: true }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', ctrlKey: true }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', altKey: true }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', repeat: true }))).toBeUndefined();
  });

  it('leaves alone what is typed in a field, but not a key pressed on a checkbox or a slider', () => {
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', target: { tagName: 'INPUT', type: 'search' } }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', target: { tagName: 'TEXTAREA' } }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', target: { tagName: 'DIV', isContentEditable: true } }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'Escape', code: 'Escape', target: { tagName: 'INPUT', type: 'text' } }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', target: { tagName: 'INPUT', type: 'checkbox' } }))).toBe('N');
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', target: { tagName: 'INPUT', type: 'range' } }))).toBe('N');
  });

  it('reads Escape, and no other named key', () => {
    expect(shortcutOf(press({ key: 'Escape', code: 'Escape' }))).toBe('Escape');
    expect(shortcutOf(press({ key: 'Enter', code: 'Enter' }))).toBeUndefined();
    expect(shortcutOf(press({ key: 'ArrowDown', code: 'ArrowDown' }))).toBeUndefined();
  });
});

describe('what a shortcut looks like', () => {
  it('stands in brackets after the name, Escape said in the view’s language', () => {
    expect(withKey('Fold all', '-', translator('en'))).toBe('Fold all (-)');
    expect(withKey('Close', 'Escape', translator('en'))).toBe('Close (Esc)');
    expect(withKey('Fermer', 'Escape', translator('fr'))).toBe('Fermer (Échap)');
  });

  it('numbers the first nine tabs from 1, and no tab past them', () => {
    expect(tabKey(0)).toBe('1');
    expect(tabKey(8)).toBe('9');
    expect(tabKey(9)).toBeUndefined();
  });
});

describe('useShortcuts', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A page with the keys of `map`, and a way to press one on it. */
  function page(map: () => Record<string, () => void>, on: () => boolean = () => true) {
    const doc = new EventTarget();
    vi.stubGlobal('document', doc);
    function Probe() {
      useShortcuts(map(), on());
      return null;
    }
    const m = new Mounted(() => <Probe />, { effects: true });
    const key = (key: string, code: string, over: Partial<KeyPress> = {}): Event => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key, code, metaKey: false, ctrlKey: false, altKey: false, repeat: false, ...over });
      doc.dispatchEvent(e);
      return e;
    };
    return { m, key, doc };
  }

  it('runs what the key pressed stands for, and keeps the key from doing anything else', () => {
    const ran: string[] = [];
    const { key } = page(() => ({ N: () => ran.push('new') }));
    const e = key('n', 'KeyN');
    expect(ran).toEqual(['new']);
    expect(e.defaultPrevented).toBe(true);
  });

  it('lets a key that stands for nothing through', () => {
    const { key } = page(() => ({ N: () => undefined }));
    expect(key('x', 'KeyX').defaultPrevented).toBe(false);
  });

  it('does nothing while off — a tab out of sight', () => {
    const ran: string[] = [];
    let on = false;
    const { key, m } = page(() => ({ N: () => ran.push('new') }), () => on);
    key('n', 'KeyN');
    expect(ran).toEqual([]);
    on = true;
    m.render();
    key('n', 'KeyN');
    expect(ran).toEqual(['new']);
  });

  it('runs the handler of the last draw, without listening twice', () => {
    const ran: string[] = [];
    let word = 'first';
    const { key, m } = page(() => ({ N: () => ran.push(word) }));
    word = 'second';
    m.render();
    key('n', 'KeyN');
    expect(ran).toEqual(['second']);
  });
});
