import { describe, expect, it, vi } from 'vitest';
import { translator } from '../src/i18n';
import { emitShortcut, followFocus, fromKeydown, shortcutOf, tabKey, withKey, type KeyPress } from '../src/lib/shortcuts';
import { useShortcuts } from '../src/hooks/useShortcuts';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const press = (over: Partial<KeyPress>): KeyPress => ({ key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, target: null, ...over });
const MAC = true;
const PC = false;

describe('shortcutOf (13/12): every shortcut with Cmd — Ctrl off the Mac', () => {
  it('reads Cmd and a letter on the Mac, Ctrl and a letter elsewhere', () => {
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', metaKey: true }), MAC)).toBe('N');
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', ctrlKey: true }), PC)).toBe('N');
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', ctrlKey: true }), MAC)).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', metaKey: true }), PC)).toBeUndefined();
  });

  it('leaves a key alone without Cmd, or with Alt, or held down', () => {
    expect(shortcutOf(press({ key: 'n', code: 'KeyN' }), MAC)).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', metaKey: true, altKey: true }), MAC)).toBeUndefined();
    expect(shortcutOf(press({ key: 'n', code: 'KeyN', metaKey: true, repeat: true }), MAC)).toBeUndefined();
  });

  it('reads a digit by its key — AZERTY’s & is 1 — and = as +', () => {
    expect(shortcutOf(press({ key: '&', code: 'Digit1', metaKey: true }), MAC)).toBe('1');
    expect(shortcutOf(press({ key: '=', code: 'Equal', metaKey: true }), MAC)).toBe('+');
    expect(shortcutOf(press({ key: '-', code: 'Minus', metaKey: true }), MAC)).toBe('-');
    expect(shortcutOf(press({ key: ',', code: 'Comma', metaKey: true }), MAC)).toBe(',');
  });

  it('reads Escape alone, but not while a field is being typed in', () => {
    expect(shortcutOf(press({ key: 'Escape', code: 'Escape' }), MAC)).toBe('Escape');
    expect(shortcutOf(press({ key: 'Escape', code: 'Escape', target: { tagName: 'INPUT', type: 'search' } }), MAC)).toBeUndefined();
    expect(shortcutOf(press({ key: 'Enter', code: 'Enter', metaKey: true }), MAC)).toBeUndefined();
  });
});

describe('fromKeydown', () => {
  it('in the editor, keeps Escape only: the editor catches the Cmd keys and sends them (host/shortcuts.ts)', () => {
    expect(fromKeydown(press({ key: 'n', code: 'KeyN', metaKey: true }), true, MAC)).toBeUndefined();
    expect(fromKeydown(press({ key: 'Escape', code: 'Escape' }), true, MAC)).toBe('Escape');
  });

  it('outside it — the preview — reads every key itself', () => {
    expect(fromKeydown(press({ key: 'n', code: 'KeyN', metaKey: true }), false, MAC)).toBe('N');
  });
});

describe('what a shortcut looks like', () => {
  it('stands in brackets after the name: ⌘ on the Mac, Ctrl+ elsewhere, Escape in the view’s language', () => {
    expect(withKey('Fold all', '-', translator('en'), MAC)).toBe('Fold all (⌘-)');
    expect(withKey('Search', 'F', translator('en'), PC)).toBe('Search (Ctrl+F)');
    expect(withKey('Close', 'Escape', translator('en'), MAC)).toBe('Close (Esc)');
    expect(withKey('Fermer', 'Escape', translator('fr'), MAC)).toBe('Fermer (Échap)');
  });

  it('numbers the first nine tabs from 1, and no tab past them', () => {
    expect(tabKey(0)).toBe('1');
    expect(tabKey(8)).toBe('9');
    expect(tabKey(9)).toBeUndefined();
  });
});

describe('useShortcuts', () => {
  function page(map: () => Record<string, () => void>, on: () => boolean = () => true) {
    function Probe() {
      useShortcuts(map(), on());
      return null;
    }
    return new Mounted(() => <Probe />, { effects: true });
  }

  it('runs what the key stands for, and says it was taken', () => {
    const ran: string[] = [];
    const m = page(() => ({ N: () => ran.push('new') }));
    expect(emitShortcut('N')).toBe(true);
    expect(ran).toEqual(['new']);
    m.unmount();
  });

  it('says a key that stands for nothing was not taken', () => {
    const m = page(() => ({ N: () => undefined }));
    expect(emitShortcut('X')).toBe(false);
    m.unmount();
  });

  it('does nothing while off — a tab out of sight', () => {
    const ran: string[] = [];
    let on = false;
    const m = page(() => ({ N: () => ran.push('new') }), () => on);
    emitShortcut('N');
    expect(ran).toEqual([]);
    on = true;
    m.render();
    emitShortcut('N');
    expect(ran).toEqual(['new']);
    m.unmount();
  });

  it('runs the handler of the last draw, without listening twice', () => {
    const ran: string[] = [];
    let word = 'first';
    const m = page(() => ({ N: () => ran.push(word) }));
    word = 'second';
    m.render();
    emitShortcut('N');
    expect(ran).toEqual(['second']);
    m.unmount();
  });
});

describe('followFocus (14/12): the page says when it has the focus — the editor does not see a click in it', () => {
  it('says where the focus is at once, then each time it comes or goes, until stopped', () => {
    const page = new EventTarget();
    const told: boolean[] = [];
    const stop = followFocus(page, () => false, (focused) => told.push(focused));
    page.dispatchEvent(new Event('focus'));
    page.dispatchEvent(new Event('blur'));
    stop();
    page.dispatchEvent(new Event('focus'));
    expect(told).toEqual([false, true, false]);
  });
});
