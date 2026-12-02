import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spoolDirs, type SpoolDirs } from '../src/paths';
import { ensureDirs, readSessions, removeSession, writeSession } from '../src/spool/persist';
import { takeDrainLock } from '../src/spool/lock';
import { appendLocalEvent, drain, MAX_EVENT_AGE_MS, SpoolWatcher } from '../src/spool/watcher';
import { MAX_ENDED } from '../src/store/open';
import type { Session } from '../src/events/types';

// `node:fs/promises` is a native module: its exports cannot be redefined via
// vi.spyOn. We mock it entirely, delegating to the real implementation
// except when a test arms one of the overrides. An override that returns
// `undefined` lets the call through to the real implementation (same
// convention for all three): this is what lets a test fake only one precise
// path (e.g. a single session id) without having to reimplement the rest.
const { unlinkOverride, writeFileOverride, readFileOverride } = vi.hoisted(() => ({
  unlinkOverride: { current: undefined as ((path: string) => Promise<void>) | undefined },
  writeFileOverride: {
    current: undefined as ((path: string, data: string) => Promise<void> | undefined) | undefined,
  },
  readFileOverride: { current: undefined as ((path: string) => Promise<string> | undefined) | undefined },
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    unlink: (path: Parameters<typeof actual.unlink>[0]) =>
      unlinkOverride.current !== undefined ? unlinkOverride.current(String(path)) : actual.unlink(path),
    writeFile: (
      path: Parameters<typeof actual.writeFile>[0],
      data: Parameters<typeof actual.writeFile>[1],
      options?: Parameters<typeof actual.writeFile>[2],
    ) => {
      const override = writeFileOverride.current?.(String(path), String(data));
      return override !== undefined ? override : actual.writeFile(path, data, options);
    },
    readFile: (
      path: Parameters<typeof actual.readFile>[0],
      encoding?: Parameters<typeof actual.readFile>[1],
    ) => {
      const override = readFileOverride.current?.(String(path));
      return override !== undefined ? override : actual.readFile(path, encoding);
    },
  };
});

let home: string;
let dirs: SpoolDirs;

// Test clock, unrelated to Date.now(): the `at` of events stays small,
// readable integers (1, 2, 3…). NOW is slightly later than those (the age of
// these events stays under MAX_EVENT_AGE_MS, without which a failure induced
// in these tests would be discarded outright instead of deferred).
const NOW = 1_000;

async function dropEvent(name: string, body: unknown): Promise<void> {
  await writeFile(join(dirs.events, name), JSON.stringify(body), 'utf8');
}

const hook = (event: string, at: number, extra: Record<string, unknown> = {}) => ({
  event, at, entrypoint: 'cli', termProgram: '',
  payload: { session_id: 's1', cwd: '/Users/dev/projet', ...extra },
});

const session = (id: string, lastEventAt: number) => ({
  id, cwd: '/x', project: 'x', origin: 'vscode' as const,
  status: 'idle' as const, toolCount: 0, lastEventAt,
});

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'koh-'));
  dirs = spoolDirs(home);
  await ensureDirs(dirs);
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  unlinkOverride.current = undefined;
  writeFileOverride.current = undefined;
  readFileOverride.current = undefined;
});

describe('drain', () => {
  it('applies the events, writes the state, then deletes the file', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-PreToolUse.json', hook('PreToolUse', 2, { tool_name: 'Bash' }));
    const res = await drain(dirs, NOW);
    expect(res.applied).toBe(2);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('running');
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);
  });

  it('processes files in the order of their name', async () => {
    await dropEvent('20-1-Stop.json', hook('Stop', 20));
    await dropEvent('10-1-UserPromptSubmit.json', hook('UserPromptSubmit', 10));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('done_unseen');
  });

  it('sets aside an unreadable file without blocking the others', async () => {
    await writeFile(join(dirs.events, '1-1-Casse.json'), '{ pas du json', 'utf8');
    await dropEvent('2-1-SessionStart.json', hook('SessionStart', 2));
    const res = await drain(dirs, NOW);
    expect(res.applied).toBe(1);
    expect(res.rejected).toBe(1);
    expect(readdirSync(dirs.rejected)).toHaveLength(1);
  });

  it('keeps the session on SessionEnd, marked ended', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW);
    const s = (await readSessions(dirs)).get('s1');
    expect(s?.endedAt).toBe(2);
    expect(s?.status).toBe('idle');
  });

  it('ignores the bridge temporary file while it is being written', async () => {
    await writeFile(join(dirs.events, '.tmp-1-Stop'), '{"incomp', 'utf8');
    const res = await drain(dirs, NOW);
    expect(res.applied).toBe(0);
    expect(res.rejected).toBe(0);
  });

  it('appendLocalEvent produces an event that drain can read', async () => {
    await dropEvent('1-1-Stop.json', hook('Stop', 1));
    await drain(dirs, NOW);
    await appendLocalEvent(dirs, { event: 'Ack', sessionId: 's1', cwd: '/Users/dev/projet' });
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('idle');
  });

  it('appendLocalEvent dates an event when told to, in its name as in its body', async () => {
    // A finding about the past — « gone since it last spoke » — is dated then,
    // so that anything the conversation said later outranks it.
    await appendLocalEvent(dirs, { event: 'Gone', sessionId: 's1', cwd: '/Users/dev/projet', at: 42 });
    const [name] = readdirSync(dirs.events).filter((f) => f.endsWith('.json'));
    expect(name).toMatch(/^42-\d+-\d+-Gone\.json$/);
    expect((JSON.parse(await readFile(join(dirs.events, name ?? ''), 'utf8')) as { at: number }).at).toBe(42);
  });

  it('concurrent appendLocalEvent calls (with no wait between them) each produce a distinct file', async () => {
    // process.pid stays constant for the whole lifetime of the extension's process:
    // two concurrent calls carrying the same event must not stomp on each other.
    const calls = [
      appendLocalEvent(dirs, { event: 'Ack', sessionId: 's1', cwd: '/Users/dev/projet' }),
      appendLocalEvent(dirs, { event: 'Ack', sessionId: 's2', cwd: '/Users/dev/projet' }),
      appendLocalEvent(dirs, { event: 'Ack', sessionId: 's3', cwd: '/Users/dev/projet' }),
    ];
    await Promise.all(calls);

    const files = readdirSync(dirs.events).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(3);

    const sessionIds = new Set<string>();
    for (const name of files) {
      const raw = await readFile(join(dirs.events, name), 'utf8');
      const parsed = JSON.parse(raw) as { payload: { session_id: string } };
      sessionIds.add(parsed.payload.session_id);
    }
    expect(sessionIds).toEqual(new Set(['s1', 's2', 's3']));
  });
});

describe('drain — a silent conversation stays', () => {
  it('removes nothing for silence alone, however long it lasts', async () => {
    // A tab left open for a week is still a conversation. Only `SessionEnd`,
    // or the user closing or removing it, takes a session off the list.
    await writeSession(dirs, session('quiet-for-a-week', 0));
    const res = await drain(dirs, 7 * 24 * 3_600_000);
    expect((await readSessions(dirs)).has('quiet-for-a-week')).toBe(true);
    expect(res).not.toHaveProperty('purged');
  });
});

describe('drain — deletion failures', () => {
  it('silently ignores a failing unlink with ENOENT (already deleted by another window)', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    const err = Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
    unlinkOverride.current = () => Promise.reject(err);

    const res = await drain(dirs, NOW);
    unlinkOverride.current = undefined;

    expect(res.applied).toBe(1);
    expect(res.rejected).toBe(0);
    expect(readdirSync(dirs.rejected)).toHaveLength(0);
    expect((await readSessions(dirs)).get('s1')?.startedAt).toBe(1);
  });

  it('sets aside an event whose deletion fails for a real reason, to avoid double-counting', async () => {
    await dropEvent('1-1-PostToolUse.json', hook('PostToolUse', 1, { tool_name: 'Bash' }));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    unlinkOverride.current = () => Promise.reject(err);

    const res = await drain(dirs, NOW);
    unlinkOverride.current = undefined;

    expect(res.applied).toBe(1);
    expect(res.rejected).toBe(1);
    expect(readdirSync(dirs.rejected).filter((f) => f.endsWith('.json'))).toHaveLength(1);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);

    // The set-aside file can no longer be reprocessed: a second drain does not
    // double the tool counter, which is cumulative.
    const res2 = await drain(dirs, NOW);
    expect(res2.applied).toBe(0);
    expect((await readSessions(dirs)).get('s1')?.toolCount).toBe(1);
  });
});

describe('drain — write failures (C2)', () => {
  it('a write failure does not make drain() throw: the event is deferred, not lost, not classed invalid', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeFileOverride.current = (path) => (path.startsWith(dirs.sessions) ? Promise.reject(err) : undefined);

    const res = await drain(dirs, NOW);
    writeFileOverride.current = undefined;

    expect(res.applied).toBe(0);
    expect(res.deferred).toBe(1);
    expect(res.rejected).toBe(0);
    // Neither deleted nor set aside to rejected/: it will be retried on the next drain.
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(1);
    expect(readdirSync(dirs.rejected)).toHaveLength(0);
    expect((await readSessions(dirs)).size).toBe(0);
  });

  it('an event whose write fails does not block the following events of the same drain', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1, { session_id: 's-panne' }));
    await dropEvent('2-1-SessionStart.json', hook('SessionStart', 1, { session_id: 's-ok' }));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    // Only fakes the write of the failing session; lets the other one through.
    writeFileOverride.current = (path) => (path.includes('s-panne') ? Promise.reject(err) : undefined);

    const res = await drain(dirs, NOW);
    writeFileOverride.current = undefined;

    expect(res.applied).toBe(1);
    expect(res.deferred).toBe(1);
    const sessions = await readSessions(dirs);
    expect(sessions.has('s-ok')).toBe(true);
    expect(sessions.has('s-panne')).toBe(false);
    // The file of the failing event stays in place; the one that succeeded is gone.
    const remaining = readdirSync(dirs.events).filter((f) => f.endsWith('.json'));
    expect(remaining).toEqual(['1-1-SessionStart.json']);
  });

  it('a transient failure resolves on its own: the next drain, without the failure, applies the event left aside', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeFileOverride.current = (path) => (path.startsWith(dirs.sessions) ? Promise.reject(err) : undefined);
    const first = await drain(dirs, NOW);
    expect(first.deferred).toBe(1);

    writeFileOverride.current = undefined;
    const second = await drain(dirs, NOW);

    expect(second.applied).toBe(1);
    expect((await readSessions(dirs)).get('s1')?.startedAt).toBe(1);
  });
});

describe('drain — permanent failure (N3)', () => {
  it("an event already older than MAX_EVENT_AGE_MS that fails is set aside to rejected/ with its reason, on the very first pass", async () => {
    // Realistic timestamp (not a small integer for reading comfort):
    // it, and only it, determines the age — no accumulated state.
    const createdAt = 10_000_000;
    await dropEvent(`${createdAt}-1-SessionStart.json`, hook('SessionStart', 1));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    // Only sessions/ is failing (like sessions/ set to 0555 in the review):
    // writing the reason to rejected/ still has to succeed.
    writeFileOverride.current = (path) => (path.includes(dirs.sessions) ? Promise.reject(err) : undefined);

    // A single call — as a window that had never seen this event would make
    // it, opened for the first time after the event went past the age
    // limit: no history of attempts to accumulate.
    const res = await drain(dirs, createdAt + MAX_EVENT_AGE_MS + 1);
    writeFileOverride.current = undefined;

    expect(res.deferred).toBe(0);
    expect(res.rejectedPermanently).toEqual([`${createdAt}-1-SessionStart.json`]);
    expect(res.rejected).toBe(1);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);

    const rejectedFiles = readdirSync(dirs.rejected);
    expect(rejectedFiles).toContain(`${createdAt}-1-SessionStart.json`);
    expect(rejectedFiles).toContain(`${createdAt}-1-SessionStart.json.reason.txt`);
    const reason = await readFile(join(dirs.rejected, `${createdAt}-1-SessionStart.json.reason.txt`), 'utf8');
    expect(reason).toContain('EACCES');

    expect((await readSessions(dirs)).size).toBe(0);
  });

  it("under MAX_EVENT_AGE_MS, the event stays deferred and retries instead of being set aside — same failure, younger", async () => {
    const createdAt = 10_000_000;
    await dropEvent(`${createdAt}-1-SessionStart.json`, hook('SessionStart', 1));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeFileOverride.current = (path) => (path.startsWith(dirs.sessions) ? Promise.reject(err) : undefined);

    // Still well under the threshold.
    const res = await drain(dirs, createdAt + MAX_EVENT_AGE_MS - 1);
    writeFileOverride.current = undefined;

    expect(res.rejectedPermanently).toEqual([]);
    expect(res.deferred).toBe(1);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(1);
    expect(readdirSync(dirs.rejected).filter((f) => f.endsWith('.json') || f.endsWith('.txt'))).toHaveLength(0);
  });

  it("the decision depends on no in-memory state: two independent calls (two « windows », no shared map) on an event of the same age settle the same way", async () => {
    const createdAt = 10_000_000;
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeFileOverride.current = (path) => (path.includes(dirs.sessions) ? Promise.reject(err) : undefined);

    // « Window A », never opened before: a single call to drain(), with
    // nothing in memory, event already old.
    await dropEvent(`${createdAt}-1-SessionStart.json`, hook('SessionStart', 1, { session_id: 's-a' }));
    const resA = await drain(dirs, createdAt + MAX_EVENT_AGE_MS + 1);
    expect(resA.rejectedPermanently).toEqual([`${createdAt}-1-SessionStart.json`]);

    // « Window B », just as fresh, on a second event of the same relative age
    // (same gap between its timestamp and `now`): same verdict, on the
    // first try, without ever having accumulated anything on THIS event.
    await dropEvent(`${createdAt}-2-SessionStart.json`, hook('SessionStart', 1, { session_id: 's-b' }));
    const resB = await drain(dirs, createdAt + MAX_EVENT_AGE_MS + 1);
    writeFileOverride.current = undefined;

    expect(resB.rejectedPermanently).toEqual([`${createdAt}-2-SessionStart.json`]);
  });

  it('SpoolWatcher.tick() signals once via onError when an event is permanently set aside, on the very first tick', async () => {
    const createdAt = 10_000_000;
    await dropEvent(`${createdAt}-1-SessionStart.json`, hook('SessionStart', 1));
    const err = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeFileOverride.current = (path) => (path.startsWith(dirs.sessions) ? Promise.reject(err) : undefined);

    const onChange = vi.fn();
    const onError = vi.fn();
    const watcher = new SpoolWatcher(dirs, onChange, onError, () => createdAt + MAX_EVENT_AGE_MS + 1, async () => undefined, () => 'keep', async () => true, async () => () => false);
    const internal = watcher as unknown as { tick: () => Promise<void> };

    await internal.tick();
    writeFileOverride.current = undefined;

    expect(onError).toHaveBeenCalledTimes(1);
    expect(readdirSync(dirs.rejected)).toContain(`${createdAt}-1-SessionStart.json`);
  });
});

describe('drain — spool directory gone (M9)', () => {
  it("recreates the spool (ensureDirs) when it finds that events/ has disappeared, rather than staying silent until the window reloads", async () => {
    // Simulates `rm -rf ~/.koh-vibe` while the extension is running.
    rmSync(home, { recursive: true, force: true });
    expect(existsSync(dirs.events)).toBe(false);

    const res = await drain(dirs, NOW);

    expect(res.applied).toBe(0);
    expect(res.rejected).toBe(0);
    expect(res.deferred).toBe(0);
    expect(existsSync(dirs.events)).toBe(true);
    expect(existsSync(dirs.sessions)).toBe(true);
    expect(existsSync(dirs.requests)).toBe(true);

    // The recreated spool works normally: an event dropped afterwards
    // (e.g. by the bridge, which no longer sees the `[[ -d "$DIR" ]]` guard fail)
    // is indeed consumed on the next drain.
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    const res2 = await drain(dirs, NOW);
    expect(res2.applied).toBe(1);
    expect((await readSessions(dirs)).get('s1')?.startedAt).toBe(1);
  });
});

describe('drain — the state is read again for each event (I1)', () => {
  it('does not bring back a conversation removed while the pass was under way', async () => {
    // One window drains at a time, but the drain is not the only thing that
    // writes a session: another window removes a row at a click. A pass that
    // held the state from its start would write the row back.
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-Stop.json', hook('Stop', 2));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('done_unseen');

    // The pass is stopped right after it has read the CONTENT of the event —
    // the point where a real `await` lets another process in.
    await dropEvent('3-1-Ack.json', hook('Ack', 3));
    let triggered = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reachedGate: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      reachedGate = resolve;
    });
    readFileOverride.current = (path) => {
      if (triggered || !path.endsWith('3-1-Ack.json')) return undefined;
      triggered = true;
      const real = readFile(path, 'utf8');
      reachedGate();
      return gate.then(() => real);
    };

    const pass = drain(dirs, NOW);
    await reached;
    await removeSession(dirs, 's1');
    release();
    const res = await pass;
    readFileOverride.current = undefined;

    expect(res.applied).toBe(1);
    expect((await readSessions(dirs)).size).toBe(0);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);
  });
});

describe("drain — late write after abandonment (N2 continued)", () => {
  it("an abandonment signal consulted right before the write keeps an abandoned run from overwriting a more recent state", async () => {
    // s1 starts out idle (startedAt=1, lastEventAt=1, toolCount=0).
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('idle');

    // « Run O » (the one a guardian will abandon): a PostToolUse.
    // Reduced against the initial idle state (read BEFORE the more recent
    // Stop), it would produce an "idle" state (PostToolUse does not touch
    // status) — the failure targeted here is that this write, if it happens
    // AFTER the Stop, unconditionally overwrites the more recent state it wrote.
    await dropEvent('2-1-PostToolUse.json', hook('PostToolUse', 2, { tool_name: 'Bash' }));

    let triggered = false;
    let releaseO: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseO = resolve;
    });
    let reachedGate: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      reachedGate = resolve;
    });
    // Intercepts the read of the SESSION FILE (not that of the event): this
    // is the real interleaving point between « O has read the state it will
    // reduce from » and « O acts on what it read ». The real read is fired
    // immediately (it captures the state still stale, before the more recent
    // Stop); only the DELIVERY to O is delayed, which is what a real `await`
    // would do between two processes.
    readFileOverride.current = (path) => {
      if (triggered || !path.endsWith('sessions/s1.json')) return undefined;
      triggered = true;
      const real = readFile(path, 'utf8');
      reachedGate();
      return gate.then(() => real);
    };

    const signal = { abandoned: false };
    const drainO = drain(dirs, NOW, signal);
    await reached; // O has started reading sessions/s1.json; not yet delivered.

    // The guardian gives up on O (simulated here without a timer: this is
    // exactly what ReentrantGuard.run() does internally at the moment of the
    // timeout). Only then can another pass start in this window — and the
    // spool O was holding is its to take (spool/lock.ts).
    signal.abandoned = true;

    // That « more recent pass » processes a Stop for the same session, in
    // full — final state: done_unseen.
    await dropEvent('3-1-Stop.json', hook('Stop', 3));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('done_unseen');

    // O resumes, with its stale read.
    releaseO();
    const resO = await drainO;
    readFileOverride.current = undefined;

    // Without the fix, O would here write its stale state (idle) over
    // done_unseen. With the fix, O consults `signal.abandoned` right before
    // the write-then-delete pair and gives up: nothing is written, nothing
    // is deleted — the invariant « write before deleting » allows this
    // abandonment without loss, the event will be reprocessed.
    const final = await readSessions(dirs);
    expect(final.get('s1')?.status).toBe('done_unseen');
    // O applied nothing itself: it gave up before writing.
    expect(resO.applied).toBe(0);
    // The fresh pass that processed the Stop also saw 2-1-PostToolUse.json
    // in its own listing (O had not yet deleted it) and processed it: the
    // event was never lost, only applied by the pass that took over — once.
    expect(final.get('s1')?.toolCount).toBe(1);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);
  });

  it('is consulted again after the awaits a SessionEnd adds on the way to the write', async () => {
    // The first look at the signal sits BEFORE `hasTranscript` and `archive`
    // — two more awaits, for a SessionEnd only, between it and the write.
    // Abandoned during either, an execution used to reach the write with a
    // state read before the fresh pass ran, and put the conversation back to
    // ended over the prompt that had just woken it.
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));

    let releaseO: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseO = resolve;
    });
    let reachedGate: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      reachedGate = resolve;
    });
    let gated = false;
    const slowTranscript = async (): Promise<boolean> => {
      if (gated) return true;
      gated = true;
      reachedGate();
      await gate;
      return true;
    };
    const signal = { abandoned: false };
    const drainO = drain(dirs, NOW, signal, undefined, 'keep', slowTranscript);
    await reached; // O has read the state and is waiting on the transcript.

    // Given up on; then a fresh pass handles the end AND the prompt that
    // followed it: the conversation is running again, and the end is history.
    signal.abandoned = true;
    await dropEvent('3-1-UserPromptSubmit.json', hook('UserPromptSubmit', 3));
    await drain(dirs, NOW, undefined, undefined, 'keep', async () => true);
    expect((await readSessions(dirs)).get('s1')?.status).toBe('running');

    releaseO();
    const resO = await drainO;

    const final = (await readSessions(dirs)).get('s1');
    expect(final?.status).toBe('running');
    expect(final?.endedAt).toBeUndefined();
    expect(resO.applied).toBe(0);
  });

  it("without abandonment (signal.abandoned stays false), behaviour is unchanged: the event applies normally", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    const signal = { abandoned: false };
    const res = await drain(dirs, NOW, signal);
    expect(res.applied).toBe(1);
    expect((await readSessions(dirs)).get('s1')?.startedAt).toBe(1);
  });
});

describe('drain — the commands a subagent runs', () => {
  it('are kept with the conversation, for every window that shows its processes', async () => {
    // The event is gone once drained, and one window drains: the mark cannot
    // live in the window that happened to see it go by.
    await dropEvent(
      '1-1-PreToolUse.json',
      hook('PreToolUse', 1, { tool_name: 'Bash', tool_input: { command: 'pnpm dev' }, agent_id: 'a1', agent_type: 'general-purpose' }),
    );
    await dropEvent('2-1-PreToolUse.json', hook('PreToolUse', 2, { tool_name: 'Read', tool_input: { file_path: '/x' } }));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')?.agentCalls).toEqual([{ target: 'pnpm dev', id: 'a1', type: 'general-purpose', at: 1 }]);

    await dropEvent('3-1-PostToolUse.json', hook('PostToolUse', 3, { tool_name: 'Bash', tool_input: { command: 'pnpm dev' } }));
    await drain(dirs, NOW);
    expect((await readSessions(dirs)).get('s1')).not.toHaveProperty('agentCalls');
  });
});

describe('drain — the artifacts it hands to the filing by project', () => {
  it('collects the artifacts published by the calls it applied, with the directory each ran in', async () => {
    const published = { artifact_id: '5f0c2b9e-7d41-4a8e-9c3b-1e6a0d2f4b70', title: 'Plans', updated: false };
    await dropEvent('1-1-PostToolUse.json', hook('PostToolUse', 1, { tool_name: 'Artifact', tool_response: published }));
    // A refusal publishes nothing, and an artifact is not a process.
    await dropEvent('2-1-PostToolUse.json', hook('PostToolUse', 2, { tool_name: 'Artifact', tool_response: 'Error: refused' }));
    const res = await drain(dirs, NOW);
    expect(res.applied).toBe(2);
    expect(res.published).toEqual([{ slug: '5f0c2b9e-7d41-4a8e-9c3b-1e6a0d2f4b70', cwd: '/Users/dev/projet' }]);
  });
});

describe('drain — several windows on one spool', () => {
  const tools = async (n: number): Promise<void> => {
    await dropEvent('1000-0000000001-SessionStart.json', hook('SessionStart', 1000));
    for (let i = 0; i < n; i += 1) {
      await dropEvent(`${2000 + i}-0000000001-PostToolUse.json`, hook('PostToolUse', 2000 + i, { tool_name: 'Read' }));
    }
  };
  const left = (): string[] => readdirSync(dirs.events).filter((f) => f !== 'rejected');

  it('applies each event once, whatever the number of windows that ask', async () => {
    // Measured before: four windows draining the same burst counted between
    // 7 and 13 % of the tools twice — and, once that was mended alone, lost a
    // few to a window writing an older state over a newer one.
    await tools(200);

    const passes = await Promise.all([1, 2, 3, 4].map(() => drain(dirs, NOW)));

    expect((await readSessions(dirs)).get('s1')?.toolCount).toBe(200);
    expect(passes.map((p) => p.applied).sort((x, y) => x - y)).toEqual([0, 0, 0, 201]);
    expect(left()).toEqual([]);
  });

  it('leaves the spool alone while another window drains it, and takes its turn after', async () => {
    const theirs = await takeDrainLock(dirs, NOW, () => true);
    await tools(3);

    expect((await drain(dirs, NOW)).applied).toBe(0);
    expect(await readSessions(dirs)).toEqual(new Map());

    await theirs?.release();
    expect((await drain(dirs, NOW)).applied).toBe(4);
  });

  it('takes over from a window that died while draining', async () => {
    await writeFile(join(dirs.locks, 'drain'), JSON.stringify({ pid: 99_999_999, at: NOW }), 'utf8');
    await tools(3);

    expect((await drain(dirs, NOW)).applied).toBe(4);
    expect(left()).toEqual([]);
  });

  it('drains what lands while it drains: nobody else will, as long as it holds the spool', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    let landed = false;
    // Asked in the middle of the pass, for the end above: the moment a hook of another conversation fires.
    const hasTranscript = async (): Promise<boolean> => {
      if (!landed) {
        landed = true;
        await dropEvent('3-2-SessionStart.json', hook('SessionStart', 3, { session_id: 's2' }));
      }
      return true;
    };

    const pass = await drain(dirs, NOW, undefined, undefined, 'keep', hasTranscript);

    expect(pass.applied).toBe(3);
    expect((await readSessions(dirs)).has('s2')).toBe(true);
    expect(left()).toEqual([]);
  });

  it('gives the spool back whatever happens to the pass: given up on, or failing', async () => {
    await tools(2);
    expect((await drain(dirs, NOW, { abandoned: true })).applied).toBe(0);
    expect(readdirSync(dirs.locks)).toEqual([]);

    writeFileOverride.current = (path) => (path.includes(`${join(home, 'sessions')}`) ? Promise.reject(new Error('disk full')) : undefined);
    expect((await drain(dirs, NOW)).deferred).toBe(3);
    writeFileOverride.current = undefined;
    expect(readdirSync(dirs.locks)).toEqual([]);

    // And the next pass has its turn.
    expect((await drain(dirs, NOW)).applied).toBe(3);
  });

  it('takes no lock for an empty spool: a lock that comes and goes would wake every window for nothing', async () => {
    const written: string[] = [];
    writeFileOverride.current = (path) => {
      written.push(path);
      return undefined;
    };
    await drain(dirs, NOW);
    writeFileOverride.current = undefined;
    expect(written).toEqual([]);
  });
});

describe('SpoolWatcher', () => {
  it('starts on a spool that is not there yet, without throwing', () => {
    // What happens next — the watch setting itself once the folder appears,
    // the timer that calls back whatever is heard — is the folder watch's
    // business, and proven there (folder-watch.test.ts).
    const missingDirs = spoolDirs(join(home, 'pas-encore-cree'));
    const watcher = new SpoolWatcher(missingDirs, vi.fn(), vi.fn(), () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);

    expect(() => watcher.start()).not.toThrow();

    watcher.stop();
  });

  it("an event dropped after the late appearance of the events folder is indeed consumed, driven by tick() (never by start()'s implicit void this.tick(), nor by the timer)", async () => {
    const missingDirs = spoolDirs(join(home, 'pas-encore-cree'));
    const onChange = vi.fn();
    const onError = vi.fn();
    const watcher = new SpoolWatcher(missingDirs, onChange, onError, () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);
    const internal = watcher as unknown as { tick: () => Promise<void> };

    // The events folder does not exist yet when this SpoolWatcher is
    // constructed (real scenario: the extension starts before any hook).
    // start() is never called here: its implicit void this.tick(), in the
    // background, would race with the explicit call below — this is exactly
    // the race the review measured (7 failures out of 10 full runs before
    // this fix). The folder appears afterwards (e.g. ensureDirs called
    // elsewhere), then an event is dropped into it.
    await ensureDirs(missingDirs);
    await writeFile(
      join(missingDirs.events, '1-1-SessionStart.json'),
      JSON.stringify(hook('SessionStart', 1)),
      'utf8',
    );

    await internal.tick();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect((await readSessions(missingDirs)).get('s1')?.startedAt).toBe(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not drain in a loop while an event keeps failing: taking the spool and giving it back is not news', async () => {
    // The lock was a file in the very folder the watcher watches. Heard as a
    // change — the folder itself is reported as changed, whatever the file is
    // called — each pass that ended on an event it could not apply started
    // the next one at once: a window spinning for the five minutes it takes
    // that event to be given up on.
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    let attempts = 0;
    writeFileOverride.current = (path) => {
      if (!path.startsWith(dirs.sessions)) return undefined;
      attempts += 1;
      return Promise.reject(new Error('disk full'));
    };
    const watcher = new SpoolWatcher(dirs, vi.fn(), vi.fn(), () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);
    try {
      watcher.start();
      await vi.waitFor(() => expect(attempts).toBeGreaterThan(0));
      await new Promise((resolve) => setTimeout(resolve, 400));
      // The pass at start-up, and at most a few for what the watch heard of the event itself.
      expect(attempts).toBeLessThan(5);
    } finally {
      watcher.stop();
      writeFileOverride.current = undefined;
    }
  });

  it('consumes what is dropped while it runs, and nothing once stopped', async () => {
    const onChange = vi.fn();
    const watcher = new SpoolWatcher(dirs, onChange, vi.fn(), () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);
    try {
      watcher.start();
      // Dropped again until heard: a watch set a moment ago may not be listening yet.
      await vi.waitFor(async () => {
        await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
        expect(onChange).toHaveBeenCalled();
      });
      // The pass under way drains until the spool is empty, and gives it back:
      // stopping the watch does not cut a drain short.
      await vi.waitFor(() => expect(readdirSync(dirs.events)).toEqual(['rejected']));

      watcher.stop();
      await dropEvent('2-1-Stop.json', hook('Stop', 2));
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(readdirSync(dirs.events)).toContain('2-1-Stop.json');
    } finally {
      watcher.stop();
    }
  });

  it('the non-reentrancy guard loses no file: an event dropped during a drain ends up consumed', async () => {
    const onChange = vi.fn();
    const onError = vi.fn();
    const watcher = new SpoolWatcher(dirs, onChange, onError, () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);
    const internal = watcher as unknown as { guard: { running: boolean }; tick: () => Promise<void> };

    // Simulates a drain already in progress.
    internal.guard.running = true;
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));

    // A trigger that arrives during the drain is a no-op: nothing is lost.
    await internal.tick();
    expect(onChange).not.toHaveBeenCalled();
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(1);

    // The ongoing drain finishes; the next trigger finds the file again.
    internal.guard.running = false;
    await internal.tick();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect((await readSessions(dirs)).get('s1')?.startedAt).toBe(1);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(0);
  });

  it('if onChange throws, tick() does not reject: onError is called and the guard falls back, the next tick works', async () => {
    const onChange = vi.fn(() => {
      throw new Error('bug dans onChange');
    });
    const onError = vi.fn();
    const watcher = new SpoolWatcher(dirs, onChange, onError, () => NOW, async () => undefined, () => 'keep', async () => true, async () => () => false);
    const internal = watcher as unknown as { guard: { running: boolean }; tick: () => Promise<void> };

    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await expect(internal.tick()).resolves.toBeUndefined();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(internal.guard.running).toBe(false);

    // The next tick did not stay stuck because of the previous one's failure.
    onChange.mockReset();
    await dropEvent('2-1-Stop.json', hook('Stop', 2));
    await internal.tick();
    expect((await readSessions(dirs)).get('s1')?.status).toBe('done_unseen');
  });
});

describe('archiving a closed conversation', () => {
  it("archives the session it is about to delete, before deleting it ('remove' policy)", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);

    const seen: Array<{ id: string; stillOnDisk: boolean }> = [];
    const archive = async (s: Session): Promise<void> => {
      seen.push({ id: s.id, stillOnDisk: existsSync(join(dirs.sessions, `${s.id}.json`)) });
    };

    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, archive, 'remove');

    expect(seen).toEqual([{ id: 's1', stillOnDisk: true }]);
    expect(existsSync(join(dirs.sessions, 's1.json'))).toBe(false);
  });

  it('archives nothing for a SessionEnd whose session was never seen', async () => {
    const archive = vi.fn(async () => undefined);
    await dropEvent('1-1-SessionEnd.json', hook('SessionEnd', 1, { session_id: 'ghost' }));
    await drain(dirs, NOW, undefined, archive);
    expect(archive).not.toHaveBeenCalled();
  });


  it('leaves the event in place when archiving fails, so it is retried', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    const failing = async (): Promise<void> => {
      throw new Error('disque plein');
    };
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    const res = await drain(dirs, NOW, undefined, failing);
    expect(res.deferred).toBe(1);
    expect(existsSync(join(dirs.sessions, 's1.json'))).toBe(true);
    expect(readdirSync(dirs.events).filter((f) => f.endsWith('.json'))).toHaveLength(1);
  });
});

describe("drain — the end policy (the 'persistent sessions' setting)", () => {
  it("'keep' leaves the row, ended, and archives it all the same", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    const seen: string[] = [];
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, async (s) => void seen.push(s.id), 'keep');
    expect(seen).toEqual(['s1']);
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
  });

  it("'remove' takes a late SessionEnd at face value: closing the tab takes the row away", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('3-1-Stop.json', hook('Stop', 3));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, undefined, 'remove');
    expect((await readSessions(dirs)).has('s1')).toBe(false);
  });

  it("'keep' ignores a late SessionEnd: a twin in another editor has spoken since", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('3-1-Stop.json', hook('Stop', 3));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, undefined, 'keep');
    const s = (await readSessions(dirs)).get('s1');
    expect(s).not.toHaveProperty('endedAt');
    expect(s?.status).toBe('done_unseen');
  });

  it('the watcher hands the policy to every pass, as read at that moment', async () => {
    let policy: 'keep' | 'remove' = 'remove';
    const watcher = new SpoolWatcher(dirs, () => undefined, () => undefined, () => NOW, async () => undefined, () => policy, async () => true, async () => () => false);
    const internal = watcher as unknown as { tick: () => Promise<void> };
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await internal.tick();
    expect((await readSessions(dirs)).has('s1')).toBe(false);

    policy = 'keep';
    await dropEvent('3-1-SessionStart.json', hook('SessionStart', 3));
    await dropEvent('4-1-SessionEnd.json', hook('SessionEnd', 4));
    await internal.tick();
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(4);
  });
});

describe('drain — a filed conversation never leaves its folder', () => {
  const filedS1 = async () => (id: string): boolean => id === 's1';

  it("'remove' leaves it in the list, ended, like 'keep' does", async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, undefined, 'remove', async () => true, filedS1);
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
  });

  it('still drops one that never got a message: there never was a conversation to keep', async () => {
    for (const policy of ['keep', 'remove'] as const) {
      await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
      await drain(dirs, NOW);
      const seen: string[] = [];
      await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
      await drain(dirs, NOW, undefined, async (s) => void seen.push(s.id), policy, async () => false, filedS1);
      expect(seen, policy).toEqual([]);
      expect((await readSessions(dirs)).has('s1'), policy).toBe(false);
    }
  });

  it('spares it when the pass caps the ended conversations', async () => {
    await writeSession(dirs, { ...session('filed-old', 0), endedAt: 0 });
    for (let i = 1; i <= MAX_ENDED; i += 1) await writeSession(dirs, { ...session(`e${i}`, i), endedAt: i });
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 100));
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 101));
    await drain(dirs, NOW, undefined, undefined, 'keep', async () => true, async () => (id: string) => id === 'filed-old');
    const left = await readSessions(dirs);
    expect(left.has('filed-old')).toBe(true);
    expect(left.has('e1')).toBe(false);
    expect(left.get('s1')?.endedAt).toBe(101);
  });

  it('the watcher asks which conversations are filed at every pass', async () => {
    const watcher = new SpoolWatcher(dirs, () => undefined, () => undefined, () => NOW, async () => undefined, () => 'remove', async () => true, filedS1);
    const internal = watcher as unknown as { tick: () => Promise<void> };
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await internal.tick();
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
  });
});

describe('drain — a conversation that never got a message', () => {
  it('drops the row on SessionEnd and archives nothing, whatever the policy: nothing to come back to', async () => {
    for (const policy of ['keep', 'remove'] as const) {
      await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
      await drain(dirs, NOW);
      const seen: string[] = [];
      await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
      await drain(dirs, NOW, undefined, async (s) => void seen.push(s.id), policy, async () => false);
      expect(seen, policy).toEqual([]);
      expect((await readSessions(dirs)).has('s1'), policy).toBe(false);
    }
  });

  it('keeps and archives one that has a transcript, under the keep policy', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    const seen: string[] = [];
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, async (s) => void seen.push(s.id), 'keep', async () => true);
    expect(seen).toEqual(['s1']);
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
  });

  it('counts every end when nobody can tell — the probe is optional', async () => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await drain(dirs, NOW);
    await dropEvent('2-1-SessionEnd.json', hook('SessionEnd', 2));
    await drain(dirs, NOW, undefined, undefined, 'keep');
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
  });
});

describe('drain — a conversation found gone (claude/lost.ts)', () => {
  const local = (event: string, at: number, sessionId = 's1') => ({ event, at, entrypoint: 'claude-vscode', termProgram: 'vscode', payload: { session_id: sessionId, cwd: '/Users/dev/projet' } });
  const started = async (): Promise<void> => {
    await dropEvent('1-1-SessionStart.json', hook('SessionStart', 1));
    await dropEvent('2-1-UserPromptSubmit.json', hook('UserPromptSubmit', 2));
    await drain(dirs, NOW);
  };

  it('ends it and archives it like the SessionEnd it never sent', async () => {
    await started();
    const seen: string[] = [];
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, async (s) => void seen.push(s.id), 'keep');
    const s = (await readSessions(dirs)).get('s1');
    expect(s?.endedAt).toBe(2);
    expect(s?.status).toBe('idle');
    expect(seen).toEqual(['s1']);
  });

  it("follows the 'remove' policy, and still spares a filed conversation", async () => {
    await started();
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, undefined, 'remove', undefined, async () => () => true);
    expect((await readSessions(dirs)).get('s1')?.endedAt).toBe(2);
    await dropEvent('3-1-UserPromptSubmit.json', hook('UserPromptSubmit', 3));
    await dropEvent('3-9-Gone.json', local('Gone', 3));
    await drain(dirs, NOW, undefined, undefined, 'remove', undefined, async () => () => false);
    expect((await readSessions(dirs)).has('s1')).toBe(false);
  });

  it('changes nothing, archives nothing and removes nothing when the conversation has spoken since — whatever the policy', async () => {
    await started();
    await dropEvent('5-1-PreToolUse.json', hook('PreToolUse', 5, { tool_name: 'Read' }));
    await drain(dirs, NOW);
    const archive = vi.fn(async () => undefined);
    // Found gone when it had last spoken at 2; it has spoken at 5 since.
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, archive, 'remove');
    const s = (await readSessions(dirs)).get('s1');
    expect(s?.status).toBe('running');
    expect(s).not.toHaveProperty('endedAt');
    expect(archive).not.toHaveBeenCalled();
  });

  it('drops one that never got a message, like any other end', async () => {
    await started();
    const archive = vi.fn(async () => undefined);
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, archive, 'keep', async () => false);
    expect((await readSessions(dirs)).has('s1')).toBe(false);
    expect(archive).not.toHaveBeenCalled();
  });

  it('removes a hidden one without a word in the history: the user had taken it off the list', async () => {
    await writeSession(dirs, { ...session('s1', 2), hidden: true });
    const archive = vi.fn(async () => undefined);
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, archive, 'keep');
    expect((await readSessions(dirs)).has('s1')).toBe(false);
    expect(archive).not.toHaveBeenCalled();
  });

  it('caps the ended conversations when it ends one, as a SessionEnd does', async () => {
    for (let i = 0; i < MAX_ENDED; i++) await writeSession(dirs, { ...session(`old-${i}`, 1), endedAt: 100 + i });
    await started();
    await dropEvent('2-9-Gone.json', local('Gone', 2));
    await drain(dirs, NOW, undefined, undefined, 'keep');
    const all = await readSessions(dirs);
    expect([...all.values()].filter((s) => s.endedAt !== undefined)).toHaveLength(MAX_ENDED);
    // The one found gone ended at 2: the oldest end of all, and the first to go.
    expect(all.has('s1')).toBe(false);
  });
});
