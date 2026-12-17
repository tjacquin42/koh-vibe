import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLines } from '../src/transcript/lines';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'koh-lines-'));
  file = join(dir, 't.jsonl');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** What `readLines` hands over for a file's content, and where it says it stopped. */
async function read(content: string | Buffer, block: number, from = 0, spy?: (length: number) => void): Promise<{ lines: string[]; offset: number }> {
  writeFileSync(file, content);
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const lines: string[] = [];
    const watched: Pick<FileHandle, 'read'> =
      spy === undefined
        ? handle
        : {
            read: ((buffer: Buffer, offset: number, length: number, position: number) => {
              spy(length);
              return handle.read(buffer, offset, length, position);
            }) as FileHandle['read'],
          };
    const offset = await readLines(watched, from, size, (some) => lines.push(...some), block);
    return { lines, offset };
  } finally {
    await handle.close();
  }
}

// Lines of every length, accents and an emoji that take two to four bytes,
// an empty line, one much longer than the blocks it is read with.
const LINES = ['un', 'été à Besançon — l’éditeur', '', '🙂'.repeat(7), 'x'.repeat(300), 'fin'];
const TEXT = `${LINES.join('\n')}\n`;

describe('readLines — the whole lines of a file, a block at a time', () => {
  it('hands over the same lines whatever the block: cut anywhere, inside a character included', async () => {
    for (let block = 1; block <= 96; block += 1) {
      expect(await read(TEXT, block), `block of ${block}`).toEqual({ lines: LINES, offset: Buffer.byteLength(TEXT) });
    }
  });

  it('never asks the file for more than a block', async () => {
    const asked: number[] = [];
    await read(TEXT, 64, 0, (length) => asked.push(length));
    expect(asked.length).toBeGreaterThan(1);
    expect(Math.max(...asked)).toBeLessThanOrEqual(64);
  });

  it('stops at the last line break: a line still being written is left for the next pass', async () => {
    const whole = 'première\nseconde\n';
    expect(await read(`${whole}${'y'.repeat(200)}`, 32)).toEqual({ lines: ['première', 'seconde'], offset: Buffer.byteLength(whole) });
    // Nothing whole at all: nothing handed over, nothing consumed.
    expect(await read('y'.repeat(200), 32)).toEqual({ lines: [], offset: 0 });
  });

  it('starts where it is told, and counts in the file’s own bytes', async () => {
    // Two bytes that are no UTF-8, then a line: decoded and measured again
    // they would count three bytes each.
    const content = Buffer.concat([Buffer.from([0xff, 0xfe, 0x0a]), Buffer.from('après\n')]);
    expect((await read(content, 1 << 20)).offset).toBe(content.length);
    expect(await read(content, 1 << 20, 3)).toEqual({ lines: ['après'], offset: content.length });
  });

  it('reads nothing from a file with nothing new', async () => {
    expect(await read('une ligne\n', 1 << 20, Buffer.byteLength('une ligne\n'))).toEqual({ lines: [], offset: 10 });
  });
});
