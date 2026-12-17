import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frenchBundle, hostSay } from '../src/host/say';

/** The extension's root, where `l10n/` ships. */
const EXTENSION = join(__dirname, '..', '..');

describe('what the host says', () => {
  it('reads the French strings the extension ships', () => {
    expect(frenchBundle(EXTENSION)?.['Koh-Vibe: link copied']).toBe('Koh-Vibe : lien copié');
  });

  it('has none where the bundle cannot be read', () => {
    expect(frenchBundle(join(EXTENSION, 'no-such-folder'))).toBeUndefined();
  });

  it('speaks French when Koh-Vibe does, and fills the arguments in', () => {
    const say = hostSay(() => 'fr-CA', EXTENSION);
    expect(say('Koh-Vibe: link copied')).toBe('Koh-Vibe : lien copié');
    expect(say('Koh-Vibe: pid {0} copied', 42)).toContain('42');
  });

  it('asks the language at each use: a change of language shows at once', () => {
    let language = 'en';
    const say = hostSay(() => language, EXTENSION);
    expect(say('Koh-Vibe: link copied')).toBe('Koh-Vibe: link copied');
    language = 'fr';
    expect(say('Koh-Vibe: link copied')).toBe('Koh-Vibe : lien copié');
  });

  it('says English, with its arguments, when the French bundle is missing', () => {
    expect(hostSay(() => 'fr', join(EXTENSION, 'no-such-folder'))('Koh-Vibe: pid {0} copied', 7)).toBe('Koh-Vibe: pid 7 copied');
  });
});
