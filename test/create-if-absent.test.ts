import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createIfAbsent } from '../src/lib/create-if-absent';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kv-create-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('createIfAbsent: a file written once, and never over what is there', () => {
  it('writes the file, with the folders it needs', async () => {
    const file = join(dir, 'a', 'b', 'rules.md');
    await createIfAbsent(file, 'first');
    expect(await readFile(file, 'utf8')).toBe('first');
  });

  it('leaves alone a file that is there: what it holds is the person’s', async () => {
    const file = join(dir, 'rules.md');
    await writeFile(file, 'mine');
    await createIfAbsent(file, 'first');
    expect(await readFile(file, 'utf8')).toBe('mine');
  });

  it('says so when the file cannot be written for another reason', async () => {
    const file = join(dir, 'taken');
    await writeFile(file, 'a file, not a folder');
    await expect(createIfAbsent(join(file, 'rules.md'), 'first')).rejects.toThrow();
  });
});
