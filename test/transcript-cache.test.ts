import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { appendFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadStats, StatsKeeper, KEEP_EVERY_MS } from '../src/transcript/cache';
import { readTranscript, type TranscriptStats } from '../src/transcript/reader';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'koh-stats-'));
  file = join(dir, 'transcripts.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const line = (entry: Record<string, unknown>): string => `${JSON.stringify(entry)}\n`;

/** A transcript that sets everything the reader takes from one. */
const FULL = [
  line({ type: 'user', gitBranch: 'feat-seo', message: { content: 'premier message' } }),
  line({ type: 'assistant', message: { usage: { input_tokens: 100, output_tokens: 20 } } }),
  line({ type: 'ai-title', aiTitle: 'Titre généré' }),
  line({ type: 'custom-title', customTitle: 'Titre choisi' }),
  line({ type: 'last-prompt', lastPrompt: 'dernier message' }),
  line({ type: 'summary', summary: 'résumé' }),
  line({ type: 'user', timestamp: '2026-11-21T10:00:00.000Z', toolUseResult: 'User rejected tool use' }),
].join('');

const keep = async (stats: Map<string, TranscriptStats>): Promise<void> => new StatsKeeper(file, () => 0).flush(stats);

describe('the transcript stats kept between windows', () => {
  it('gives back everything a transcript was read as', async () => {
    // Also the tripwire of the cache: a field the reader learns to take, and
    // this file does not keep, fails here — and means a new CACHE_VERSION,
    // or the transcripts already read never get it.
    const transcript = join(dir, 't.jsonl');
    await writeFile(transcript, FULL);
    const stats = await readTranscript(transcript);
    expect(Object.keys(stats).sort()).toEqual(
      ['aiTitle', 'branch', 'customTitle', 'firstPrompt', 'input', 'interruptedAt', 'lastPrompt', 'offset', 'output', 'summary', 'title'].sort(),
    );

    await keep(new Map([['s1', stats]]));

    expect(await loadStats(file)).toEqual(new Map([['s1', stats]]));
  });

  it('lets the next window start where this one stopped: nothing is read twice', async () => {
    const transcript = join(dir, 't.jsonl');
    await writeFile(transcript, FULL);
    await keep(new Map([['s1', await readTranscript(transcript)]]));

    await appendFile(transcript, line({ type: 'assistant', message: { usage: { input_tokens: 5, output_tokens: 1 } } }));
    const next = await readTranscript(transcript, (await loadStats(file)).get('s1'));

    expect(next.input).toBe(105);
    expect(next.title).toBe('Titre choisi');
  });

  it('derives the title again rather than trusting the one written', async () => {
    writeFileSync(file, JSON.stringify({ version: 1, stats: { s1: { offset: 10, input: 1, output: 2, aiTitle: 'Le vrai', title: 'Un autre' } } }));
    expect((await loadStats(file)).get('s1')).toEqual({ offset: 10, input: 1, output: 2, aiTitle: 'Le vrai', title: 'Le vrai' });
  });

  it('starts from nothing without a file, with an unreadable one, or with one of another version', async () => {
    expect(await loadStats(file)).toEqual(new Map());
    writeFileSync(file, 'pas du JSON');
    expect(await loadStats(file)).toEqual(new Map());
    writeFileSync(file, JSON.stringify({ version: 0, stats: { s1: { offset: 10, input: 1, output: 2 } } }));
    expect(await loadStats(file)).toEqual(new Map());
    writeFileSync(file, JSON.stringify([1, 2]));
    expect(await loadStats(file)).toEqual(new Map());
  });

  it('keeps only what reads as stats, under what reads as a session id', async () => {
    const good = { offset: 10, input: 1, output: 2 };
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        stats: {
          ok: { ...good, branch: 'main' },
          '../evil': good,
          negative: { ...good, offset: -1 },
          fraction: { ...good, offset: 1.5 },
          text: { ...good, input: '1' },
          missing: { offset: 10, input: 1 },
          list: [good],
          // An odd field is left out; the entry stands.
          odd: { ...good, branch: 42, aiTitle: '', interruptedAt: 'hier' },
        },
      }),
    );
    expect(await loadStats(file)).toEqual(
      new Map<string, TranscriptStats>([
        ['ok', { ...good, branch: 'main' }],
        ['odd', good],
      ]),
    );
  });
});

describe('StatsKeeper — when the stats are written', () => {
  const stats = (offset: number): Map<string, TranscriptStats> => new Map([['s1', { offset, input: 1, output: 2 }]]);
  const written = (): number | undefined => {
    try {
      return (JSON.parse(readFileSync(file, 'utf8')) as { stats: { s1: { offset: number } } }).stats.s1.offset;
    } catch {
      return undefined;
    }
  };

  it('writes what moved, at most once per delay: a conversation at work moves at every line', async () => {
    const clock = { now: 1_000_000 };
    const keeper = new StatsKeeper(file, () => clock.now);

    await keeper.keep(stats(10));
    expect(written()).toBe(10);

    clock.now += KEEP_EVERY_MS - 1;
    await keeper.keep(stats(20));
    expect(written()).toBe(10);

    clock.now += 1;
    await keeper.keep(stats(20));
    expect(written()).toBe(20);
  });

  it('writes nothing while nothing moved', async () => {
    const clock = { now: 1_000_000 };
    const keeper = new StatsKeeper(file, () => clock.now);
    await keeper.keep(stats(10));
    rmSync(file);

    clock.now += KEEP_EVERY_MS * 10;
    await keeper.keep(stats(10));

    expect(written()).toBeUndefined();
  });

  it('writes at once when the window closes, whatever the delay', async () => {
    const clock = { now: 1_000_000 };
    const keeper = new StatsKeeper(file, () => clock.now);
    await keeper.keep(stats(10));

    await keeper.flush(stats(20));

    expect(written()).toBe(20);
  });

  it('never fails for a file that cannot be written', async () => {
    const keeper = new StatsKeeper(join(dir, 'gone', 'transcripts.json'), () => 0);
    await expect(keeper.flush(stats(10))).resolves.toBeUndefined();
  });
});
