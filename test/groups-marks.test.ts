import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyGroups, parseGroups, serializeGroups, sessionMarkOf, setSessionColor, setSessionPinned } from '../src/groups/model';
import { colorSessionCommand, pinSessionCommand } from '../src/groups/commands';
import { readGroups, updateGroups } from '../src/groups/store';

describe('a conversation\'s own colour and pin (17/12)', () => {
  it('reads them back from the file, and drops what is not one', () => {
    const s = parseGroups(
      JSON.stringify({
        version: 1,
        groups: [],
        assignments: {},
        sessionMarks: { a: { color: 'pink', pinned: true }, b: { color: 'blue' }, c: { pinned: true }, d: { pinned: 'yes', color: 4 }, e: 'red', '': { pinned: true } },
      }),
    );
    expect(sessionMarkOf(s, 'a')).toEqual({ color: 'pink', pinned: true });
    expect(sessionMarkOf(s, 'b')).toEqual({ color: 'blue' });
    expect(sessionMarkOf(s, 'c')).toEqual({ pinned: true });
    expect(sessionMarkOf(s, 'd')).toBeUndefined();
    expect(sessionMarkOf(s, 'e')).toBeUndefined();
    expect(s.unknown).toEqual({});
  });

  it('writes no field while no conversation carries one', () => {
    expect(JSON.parse(serializeGroups(emptyGroups()))).not.toHaveProperty('sessionMarks');
    const off = setSessionPinned(setSessionPinned(emptyGroups(), 'a', true), 'a', false);
    expect(JSON.parse(serializeGroups(off))).not.toHaveProperty('sessionMarks');
  });

  it('sets the colour, replaces it, and takes it away without touching the pin', () => {
    const pinned = setSessionPinned(emptyGroups(), 'a', true);
    const red = setSessionColor(pinned, 'a', 'red');
    expect(sessionMarkOf(red, 'a')).toEqual({ pinned: true, color: 'red' });
    expect(sessionMarkOf(setSessionColor(red, 'a', 'green'), 'a')).toEqual({ pinned: true, color: 'green' });
    expect(sessionMarkOf(setSessionColor(red, 'a', undefined), 'a')).toEqual({ pinned: true });
  });

  it('pins and unpins without touching the colour, and leaves the others alone', () => {
    const s = setSessionColor(setSessionColor(emptyGroups(), 'a', 'red'), 'b', 'blue');
    const on = setSessionPinned(s, 'a', true);
    expect(sessionMarkOf(on, 'a')).toEqual({ color: 'red', pinned: true });
    expect(sessionMarkOf(on, 'b')).toEqual({ color: 'blue' });
    expect(sessionMarkOf(setSessionPinned(on, 'a', false), 'a')).toEqual({ color: 'red' });
  });

  it('round-trips through the file', () => {
    const s = setSessionPinned(setSessionColor(emptyGroups(), 'a', 'pink'), 'a', true);
    expect(sessionMarkOf(parseGroups(serializeGroups(s)), 'a')).toEqual({ color: 'pink', pinned: true });
  });
});

describe('a conversation\'s marks in the shared file', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'koh-marks-'));
    file = join(dir, 'groups.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('the commands write them', async () => {
    await colorSessionCommand(file, 'a', 'pink');
    await pinSessionCommand(file, 'a', true);
    expect(sessionMarkOf(await readGroups(file), 'a')).toEqual({ color: 'pink', pinned: true });
    await colorSessionCommand(file, 'a', undefined);
    expect(sessionMarkOf(await readGroups(file), 'a')).toEqual({ pinned: true });
  });

  it('a pin set here and a colour set by another window on another conversation both land', async () => {
    const out = await updateGroups(file, async (s) => {
      const fresh = parseGroups((await readFile(file, 'utf8').catch(() => '{}')));
      await writeFile(file, serializeGroups(setSessionColor(fresh, 'b', 'blue')));
      return setSessionPinned(s, 'a', true);
    });
    expect(sessionMarkOf(out, 'a')).toEqual({ pinned: true });
    expect(sessionMarkOf(out, 'b')).toEqual({ color: 'blue' });
  });

  it('an unpin here is not undone by the fresher state', async () => {
    await pinSessionCommand(file, 'a', true);
    const out = await updateGroups(file, async (s) => {
      const fresh = parseGroups(await readFile(file, 'utf8'));
      await writeFile(file, serializeGroups(setSessionColor(fresh, 'b', 'blue')));
      return setSessionPinned(s, 'a', false);
    });
    expect(sessionMarkOf(out, 'a')).toBeUndefined();
    expect(sessionMarkOf(await readGroups(file), 'b')).toEqual({ color: 'blue' });
  });
});
