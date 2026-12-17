/**
 * How much of a transcript is held at a time. A transcript runs to hundreds
 * of megabytes, and all of them are read when a window opens: held whole,
 * that pass took over a gigabyte of memory and stopped the extension host for
 * half a second at a stretch. Only a line longer than a block is held whole —
 * it has to be parsed in one piece.
 */
export const BLOCK_BYTES = 1 << 20;

const LINE_BREAK = 0x0a;

/** What is read from: an open file (`FileHandle`), or anything that fills a block from a position the same way. */
export interface BlockReader {
  read(block: Buffer, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
}

/**
 * Hands `take` the whole lines an open file holds between `from` and `size`,
 * a block at a time, and returns where the last of them ends — the offset to
 * start from next time. A line still being written is not handed over: it is
 * read again, whole, on the next pass.
 *
 * Every reader of a transcript goes through here: a file that only ever
 * grows, read from where the last pass stopped. The offset is counted in the
 * file's own bytes, never in decoded text — a byte that is not UTF-8 decodes
 * to a character three bytes long — and the blocks are cut at line breaks
 * before anything is decoded, so no character is ever split.
 */
export async function readLines(
  handle: BlockReader,
  from: number,
  size: number,
  take: (lines: string[]) => void,
  blockBytes = BLOCK_BYTES,
): Promise<number> {
  const block = Buffer.allocUnsafe(Math.max(1, Math.min(blockBytes, size - from)));
  // The beginning of a line the blocks read so far did not finish.
  const unfinished: Buffer[] = [];
  let offset = from;
  let position = from;
  while (position < size) {
    const wanted = Math.min(block.length, size - position);
    const { bytesRead } = await handle.read(block, 0, wanted, position);
    // Bounded to bytesRead: beyond it the block holds what was there before
    // — uninitialized memory, or the previous block — never to be decoded.
    const read = block.subarray(0, bytesRead);
    const lastBreak = read.lastIndexOf(LINE_BREAK);
    const whole = lastBreak < 0 ? undefined : read.subarray(0, lastBreak);
    // Copied: the block is written over by the next read.
    const rest = Buffer.from(lastBreak < 0 ? read : read.subarray(lastBreak + 1));
    if (whole !== undefined) {
      take((unfinished.length === 0 ? whole : Buffer.concat([...unfinished, whole])).toString('utf8').split('\n'));
      unfinished.length = 0;
      offset = position + lastBreak + 1;
    }
    if (rest.length > 0) unfinished.push(rest);
    position += bytesRead;
    // Fewer bytes than its size promised: the file was cut short meanwhile.
    if (bytesRead < wanted) break;
  }
  return offset;
}
