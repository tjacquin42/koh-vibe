import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diskFiles, recentTranscripts, type TranscriptFiles } from '../src/host/transcripts';

const NOW = Date.parse('2026-11-14T10:00:00.000Z');
const DAY = 86_400_000;

describe('recentTranscripts — the transcripts that moved lately', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kvn-recent-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** A transcript of `bytes` bytes, last written `ago` before NOW. */
  async function transcript(path: string, bytes: number, ago: number): Promise<void> {
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, 'x'.repeat(bytes));
    await utimes(path, new Date(NOW - ago), new Date(NOW - ago));
  }

  it('lists what moved since, each conversation followed by its subagents, with its size and date', async () => {
    const a = join(root, '-work-a');
    const b = join(root, '-work-b');
    await transcript(join(a, 's1.jsonl'), 10, 60_000);
    await transcript(join(a, 's1', 'subagents', 'agent-x.jsonl'), 20, 120_000);
    await transcript(join(a, 's1', 'subagents', 'agent-old.jsonl'), 5, 3 * DAY);
    await transcript(join(a, 'stale.jsonl'), 30, 2 * DAY);
    await transcript(join(b, 's2.jsonl'), 40, 30_000);
    await writeFile(join(b, 'notes.txt'), 'not a transcript');

    const found = await recentTranscripts(root, NOW - DAY);

    expect(found).toEqual([
      { path: join(a, 's1.jsonl'), sessionId: 's1', subagent: false, size: 10, mtimeMs: NOW - 60_000 },
      { path: join(a, 's1', 'subagents', 'agent-x.jsonl'), sessionId: 's1', subagent: true, size: 20, mtimeMs: NOW - 120_000 },
      { path: join(b, 's2.jsonl'), sessionId: 's2', subagent: false, size: 40, mtimeMs: NOW - 30_000 },
    ]);
  });

  it('does not look for the subagents of a conversation that did not move: it writes when it starts one, and when one answers', async () => {
    const a = join(root, '-work-a');
    await transcript(join(a, 'stale.jsonl'), 30, 2 * DAY);
    await transcript(join(a, 'stale', 'subagents', 'agent-x.jsonl'), 20, 60_000);
    const listed: string[] = [];
    const files: TranscriptFiles = { ...diskFiles, listJsonl: (dir) => (listed.push(dir), diskFiles.listJsonl(dir)) };

    expect(await recentTranscripts(root, NOW - DAY, files)).toEqual([]);
    expect(listed).toEqual([a]);
  });

  it('asks the disk about several files at a time, and never about too many', async () => {
    const a = join(root, '-work-a');
    for (let i = 0; i < 20; i += 1) {
      await transcript(join(a, `s${i}.jsonl`), 1, 60_000);
      await transcript(join(a, `s${i}`, 'subagents', 'agent-x.jsonl'), 1, 60_000);
    }
    let inFlight = 0;
    let most = 0;
    const files: TranscriptFiles = {
      ...diskFiles,
      stat: async (path) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        try {
          return await diskFiles.stat(path);
        } finally {
          inFlight -= 1;
        }
      },
    };

    expect(await recentTranscripts(root, NOW - DAY, files)).toHaveLength(40);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(8);
  });

  it('finds nothing where there is no folder', async () => {
    expect(await recentTranscripts(join(root, 'missing'), NOW - DAY)).toEqual([]);
  });
});
