import { isValidSessionId } from '../events/parse';
import { isRecord, nonEmptyString } from '../lib/json';
import { readRaw, writeAtomic } from '../lib/shared-file';
import { titleOf, type TranscriptStats } from './reader';

/**
 * What the transcripts were read as, kept from one window to the next.
 *
 * A window that opens knows nothing of them, and a transcript is only ever
 * appended to: without this file every one of them is read again from its
 * first byte — over a gigabyte on a machine in use, a second and a half of
 * the extension host — to find what the window closed a moment ago already
 * knew. With it, a window reads what was added since.
 *
 * A cache and nothing more. A file that is missing, unreadable or from
 * another version costs one full read; a transcript shorter than its kept
 * offset is read again from the start (transcript/reader.ts). Every window
 * writes the whole of what it knows and the last one wins: they all read the
 * same transcripts.
 */

/**
 * Bumped whenever the reader takes something more from a transcript, or reads
 * it differently: an older file is then ignored — once — instead of leaving
 * every transcript already read without what the new reader would have found.
 */
const CACHE_VERSION = 1;

/** The names and the branch: each a string with something in it, or absent. */
const TEXTS = ['branch', 'customTitle', 'aiTitle', 'lastPrompt', 'summary', 'firstPrompt'] as const;

/** A count of bytes or of tokens, as the reader produces them. */
function count(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
}

function statsOf(v: unknown): TranscriptStats | undefined {
  if (!isRecord(v)) return undefined;
  const offset = count(v['offset']);
  const input = count(v['input']);
  const output = count(v['output']);
  if (offset === undefined || input === undefined || output === undefined) return undefined;
  const stats: TranscriptStats = { offset, input, output };
  for (const key of TEXTS) {
    const text = nonEmptyString(v[key]);
    if (text !== undefined) stats[key] = text;
  }
  const interruptedAt = v['interruptedAt'];
  if (typeof interruptedAt === 'number' && Number.isFinite(interruptedAt)) stats.interruptedAt = interruptedAt;
  // Derived, so derived again: the file is not asked which name wins.
  const title = titleOf(stats);
  if (title !== undefined) stats.title = title;
  return stats;
}

/** The stats a file holds, by session id — none for anything that does not read as this version's file. */
export async function loadStats(file: string): Promise<Map<string, TranscriptStats>> {
  const out = new Map<string, TranscriptStats>();
  const raw = await readRaw(file);
  if (raw === undefined) return out;
  let root: unknown;
  try {
    root = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!isRecord(root) || root['version'] !== CACHE_VERSION || !isRecord(root['stats'])) return out;
  for (const [id, value] of Object.entries(root['stats'])) {
    const stats = isValidSessionId(id) ? statsOf(value) : undefined;
    if (stats !== undefined) out.set(id, stats);
  }
  return out;
}

/**
 * How often the stats are written while they move. A conversation at work
 * adds to its transcript at every line; what a window that opens meanwhile
 * misses is half a minute of one transcript, which it reads.
 */
export const KEEP_EVERY_MS = 30_000;

/** Writes the stats as they move, and no more often than `KEEP_EVERY_MS`. Never fails: a cache that is not written is a read to do again. */
export class StatsKeeper {
  private writtenAt: number | undefined;
  private writtenMark: number | undefined;

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** After a pass over the transcripts: written if something moved and the last write is old enough. */
  async keep(stats: ReadonlyMap<string, TranscriptStats>): Promise<void> {
    if (this.writtenAt !== undefined && this.now() - this.writtenAt < KEEP_EVERY_MS) return;
    await this.flush(stats);
  }

  /** When the window closes: written now, if anything moved since the last write. */
  async flush(stats: ReadonlyMap<string, TranscriptStats>): Promise<void> {
    const mark = markOf(stats);
    if (mark === this.writtenMark) return;
    this.writtenAt = this.now();
    this.writtenMark = mark;
    await writeAtomic(this.file, JSON.stringify({ version: CACHE_VERSION, stats: Object.fromEntries(stats) })).catch(() => undefined);
  }
}

/**
 * A number that moves when the stats do. Offsets only grow, or fall back to
 * zero with a transcript replaced, and a session comes or goes: their sum and
 * their number say so without comparing every entry. Two changes that cancel
 * out exactly only postpone a write to the next one.
 */
function markOf(stats: ReadonlyMap<string, TranscriptStats>): number {
  let mark = stats.size;
  for (const s of stats.values()) mark += s.offset;
  return mark;
}
