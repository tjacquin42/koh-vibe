import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isErrnoException } from './errno';

/**
 * Writes `content` to `path` if no file is there, with the folders it needs.
 * A file that is there is never written over: what it holds is the person's
 * — their rules. Any other failure is thrown.
 */
export async function createIfAbsent(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  try {
    // `wx`: written only if absent, without a check-then-write race.
    await writeFile(path, content, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if (!isErrnoException(err) || err.code !== 'EEXIST') throw err;
  }
}
