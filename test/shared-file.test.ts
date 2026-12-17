import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isErrnoException } from '../src/lib/errno';
import { writeAtomic } from '../src/lib/shared-file';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'koh-atomic-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('writeAtomic', () => {
  it('replaces the file with the new content, and leaves nothing beside it', async () => {
    const file = join(dir, 'state.json');
    writeFileSync(file, 'old');

    await writeAtomic(file, 'new');

    expect(readFileSync(file, 'utf8')).toBe('new');
    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  it('lets two writers of one process write the same file at once: each stages under a name of its own', async () => {
    // Two feeds of the same file live in one extension host. Staged under the
    // process id alone, one renamed the other's half-written file into place.
    const file = join(dir, 'state.json');
    const big = 'a'.repeat(1 << 20);

    await Promise.all([writeAtomic(file, big), writeAtomic(file, 'b')]);

    expect([big, 'b']).toContain(readFileSync(file, 'utf8'));
    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  it('stages under a name the watchers of the folder ignore', async () => {
    // `.tmp-…`: what the spool drain skips, and what the views' watcher does
    // not rebuild for. Read off the error of a staging that cannot be written.
    const failure: unknown = await writeAtomic(join(dir, 'missing', 'state.json'), 'new').catch((err: unknown) => err);

    expect(isErrnoException(failure) ? basename(failure.path ?? '') : '').toMatch(/^\.tmp-state\.json-/);
  });

  it('fails when the file cannot be put in place, and takes its staging file away', async () => {
    const file = join(dir, 'state.json');
    mkdirSync(file);

    await expect(writeAtomic(file, 'new')).rejects.toThrow();

    expect(readdirSync(dir)).toEqual(['state.json']);
  });
});
