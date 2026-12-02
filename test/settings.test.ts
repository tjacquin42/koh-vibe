import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETTING_TOGGLES } from '../src/ui/footer-tree';
import { defaultSettings, parseSettings, serializeSettings, settingsPatch } from '../src/settings/model';
import { readSettings, writeSettings } from '../src/settings/store';
import { settingsFile } from '../src/paths';

const scratch = (): string => mkdtempSync(join(tmpdir(), 'koh-set-'));

describe('parseSettings', () => {
  it('reads back what was written', () => {
    expect(parseSettings('{"volume":0.3,"persistent":false,"expireTemporary":true,"animate":false}')).toEqual({
      volume: 0.3,
      persistent: false,
      expireTemporary: true,
      animate: false,
    });
  });

  it('falls back to the default values when the file is unreadable', () => {
    expect(parseSettings('pas du json')).toEqual(defaultSettings());
    expect(parseSettings('[]')).toEqual(defaultSettings());
  });

  it('recovers each field SEPARATELY', () => {
    // A corrupted volume must not drag the checkboxes down with it: otherwise
    // a single bad value makes it look like every setting was lost.
    const s = parseSettings('{"volume":"beaucoup","persistent":false}');
    expect(s.volume).toBe(defaultSettings().volume);
    expect(s.persistent).toBe(false);
  });

  it('makes the round trip through the file', () => {
    const s = { volume: 0.9, persistent: false, expireTemporary: true, animate: true };
    expect(parseSettings(serializeSettings(s))).toEqual(s);
  });

  it('drops the sound names an older version stored: the two chimes are fixed, only the volume is a setting', () => {
    const s = parseSettings('{"waiting":"Funk","done":"","volume":0.3}');
    expect(s).toEqual({ ...defaultSettings(), volume: 0.3 });
    expect(JSON.parse(serializeSettings(s))).toEqual({ version: 1, volume: 0.3, persistent: true, expireTemporary: true, animate: true });
  });
});

describe('the shared settings file', () => {
  it('lives at the root of the state, next to the folder layout', () => {
    // This is what makes it common to every editor: the same machine must
    // not play at two volumes depending on which window is looking at it.
    expect(settingsFile('/racine')).toBe(join('/racine', 'settings.json'));
  });

  it('is worth the default values when it does not exist', async () => {
    expect(await readSettings(join(scratch(), 'absent.json'))).toEqual(defaultSettings());
  });

  it('writes one field without erasing the others', async () => {
    const file = join(scratch(), 'settings.json');
    await writeSettings(file, { volume: 0.4, animate: false });
    await writeSettings(file, { volume: 0.8 });
    expect(await readSettings(file)).toEqual({ volume: 0.8, persistent: true, expireTemporary: true, animate: false });
  });

  it('reads before writing: setting the volume does not overwrite a box unticked in between', async () => {
    const file = join(scratch(), 'settings.json');
    await writeSettings(file, { volume: 0.4 });
    // Another window writes while we are still holding the old state in hand.
    writeFileSync(file, serializeSettings({ ...defaultSettings(), persistent: false }), 'utf8');
    await writeSettings(file, { volume: 0.2 });
    expect(await readSettings(file)).toEqual({ ...defaultSettings(), persistent: false, volume: 0.2 });
  });

  it('keeps both fields when two writes from one window overlap', async () => {
    // Two clicks before the first write has landed, or two commands at once.
    // Each used to read the same "before" and write the WHOLE object, so
    // whichever rename came second silently reverted the other's field. Same
    // guarantee, proven the same way, as the folder layout (groups-store).
    const file = join(scratch(), 'settings.json');
    await Promise.all([writeSettings(file, { animate: false }), writeSettings(file, { volume: 0.2 })]);
    const s = await readSettings(file);
    expect(s.animate).toBe(false);
    expect(s.volume).toBe(0.2);
  });

  it('leaves no temporary file behind', async () => {
    const dir = scratch();
    const file = join(dir, 'settings.json');
    await writeSettings(file, { volume: 0.1 });
    expect(readdirSync(dir)).toEqual(['settings.json']);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe.each(SETTING_TOGGLES)('the « %s » checkbox', (key) => {
  it('is on until someone turns it off: a fresh install, a file that never mentions it', () => {
    expect(defaultSettings()[key]).toBe(true);
    expect(parseSettings('{"volume":0.2}')[key]).toBe(true);
  });

  it('keeps a chosen off, and makes the round trip', () => {
    expect(parseSettings(JSON.stringify({ [key]: false }))[key]).toBe(false);
    expect(parseSettings(serializeSettings({ ...defaultSettings(), [key]: false }))[key]).toBe(false);
  });

  it('reads anything but a boolean as the default, without touching the rest', () => {
    const s = parseSettings(JSON.stringify({ volume: 0.2, [key]: 'non' }));
    expect(s[key]).toBe(true);
    expect(s.volume).toBe(0.2);
  });

  it('is written like any other field, and survives a volume change', async () => {
    const file = join(scratch(), 'settings.json');
    await writeSettings(file, settingsPatch(key, false));
    await writeSettings(file, { volume: 0.2 });
    expect((await readSettings(file))[key]).toBe(false);
  });
});

describe('settingsPatch — what a checked box writes to the file', () => {
  // The bug this guards against: the wiring wrote `key === 'persistent' ?
  // {persistent} : {expireTemporary}`, a BINARY ternary over a union that
  // counts three. Checking « Animated dots » toggled « Temporary
  // conversations expire », and nothing ever wrote `animate`. TypeScript
  // could not say anything: a ternary over three cases remains valid.
  //
  // The loop starts from SETTING_TOGGLES rather than a list written here: a
  // fourth toggle added tomorrow is covered the day it is added.
  it('writes the requested toggle, and only that one', () => {
    for (const key of SETTING_TOGGLES) {
      for (const on of [true, false]) {
        expect(settingsPatch(key, on), `${key} → ${String(on)}`).toEqual({ [key]: on });
      }
    }
  });
});
