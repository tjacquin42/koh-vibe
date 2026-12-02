import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, chmodSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const BRIDGE = join(process.cwd(), 'bin/koh-vibe-bridge');
let home: string;

/**
 * `spawnSync` rather than `execFileSync`: when the spool does not exist, the
 * bridge exits BEFORE reading its input (that is the intended behavior),
 * and the parent then gets EPIPE writing into an already-closed pipe.
 * `execFileSync` turned that into an exception — an intermittently red
 * test, for a bridge that behaved exactly as it should. Here the EPIPE is
 * what it is: a race on the caller's side, unrelated to the exit code being
 * checked.
 */
function run(event: string, stdin: string, env: Record<string, string> = {}): number {
  const res = spawnSync(BRIDGE, [event], {
    input: stdin,
    env: { ...process.env, KOH_VIBE_HOME: home, ...env },
    encoding: 'utf8',
  });
  if (res.error !== undefined && (res.error as NodeJS.ErrnoException).code !== 'EPIPE') throw res.error;
  expect(res.stdout).toBe(''); // nothing on stdout, ever
  return res.status ?? 0;
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'koh-'));
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe('koh-vibe-bridge', () => {
  it('drops one file per event, payload intact', () => {
    mkdirSync(join(home, 'events'), { recursive: true });
    run('PreToolUse', '{"session_id":"abc","cwd":"/tmp/p","tool_name":"Bash"}', {
      CLAUDE_CODE_ENTRYPOINT: 'cli',
      TERM_PROGRAM: 'ghostty',
    });
    const files = readdirSync(join(home, 'events')).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(1);
    const written: unknown = JSON.parse(readFileSync(join(home, 'events', files[0]!), 'utf8'));
    expect(written).toMatchObject({
      event: 'PreToolUse',
      entrypoint: 'cli',
      termProgram: 'ghostty',
      payload: { session_id: 'abc', cwd: '/tmp/p', tool_name: 'Bash' },
    });
  });

  it('writes an event that still reads, whatever the environment and the event name hold', () => {
    // Both end between quotes in the file, and the name in the file's own
    // name: a quote in a terminal's name made every event of that terminal
    // unreadable — a dashboard that stays empty, and says nothing.
    mkdirSync(join(home, 'events'), { recursive: true });
    run('Stop"/../x', '{"session_id":"abc","cwd":"/tmp/p"}', {
      CLAUDE_CODE_ENTRYPOINT: 'cli"\\',
      TERM_PROGRAM: 'My "Term"\\ 2.0',
    });
    const files = readdirSync(join(home, 'events'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^\d+-\d{10}-Stopx\.json$/);
    expect(JSON.parse(readFileSync(join(home, 'events', files[0]!), 'utf8'))).toMatchObject({
      event: 'Stopx',
      entrypoint: 'cli',
      termProgram: 'My Term 2.0',
      payload: { session_id: 'abc' },
    });
  });

  it('zero-pads the pid in the file name, so lexicographic sort does not depend on its width', () => {
    // Two events from the same millisecond are only distinguished by the
    // file name's sort once the timestamp field is equal; a non-zero-padded
    // pid sorts "9" after "10" even though 9 < 10. A fixed-width pid closes
    // that ambiguity, whatever the pid's actual value.
    mkdirSync(join(home, 'events'), { recursive: true });
    run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}');
    const files = readdirSync(join(home, 'events')).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(1);
    const match = /^\d{13}-(\d+)-Stop\.json$/.exec(files[0]!);
    expect(match).not.toBeNull();
    expect(match?.[1]).toHaveLength(10);
  });

  it('leaves no temporary file behind', () => {
    mkdirSync(join(home, 'events'), { recursive: true });
    run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}');
    expect(readdirSync(join(home, 'events')).filter((f) => f.startsWith('.tmp'))).toHaveLength(0);
  });

  it('exits with 0 when the spool does not exist', () => {
    expect(run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}')).toBe(0);
  });

  it('exits with 0 when the spool is read-only', () => {
    const events = join(home, 'events');
    mkdirSync(events, { recursive: true });
    chmodSync(events, 0o500);
    expect(run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}')).toBe(0);
    chmodSync(events, 0o700);
  });

  it("never disturbs the Claude Code session calling it: nothing on stderr even when the spool is not writable (M1)", () => {
    // execFileSync only gives access to stderr on failure: spawnSync
    // captures it always, regardless of the exit code.
    const events = join(home, 'events');
    mkdirSync(events, { recursive: true });
    chmodSync(events, 0o500);
    const res = spawnSync(BRIDGE, ['Stop'], {
      input: '{"session_id":"abc","cwd":"/tmp/p"}',
      env: { ...process.env, KOH_VIBE_HOME: home },
      encoding: 'utf8',
    });
    chmodSync(events, 0o700);

    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
    expect(res.stderr).toBe('');
  });

  describe('the spool is a queue, not an archive', () => {
    // The two limits, read from the bridge itself rather than written again here.
    const limit = (name: string): number => {
      const found = new RegExp(`^${name}=(\\d+)$`, 'm').exec(readFileSync(BRIDGE, 'utf8'));
      if (found === null) throw new Error(`${name} not found in the bridge`);
      return Number(found[1]);
    };
    const MAX = limit('SPOOL_MAX');
    const KEEP = limit('SPOOL_KEEP');
    const waiting = (): string[] => readdirSync(join(home, 'events')).filter((f) => f.endsWith('.json')).sort();
    /** `n` events nobody drained, the oldest first: their names sort as they were dropped. */
    const backlog = (n: number): string[] => {
      mkdirSync(join(home, 'events', 'rejected'), { recursive: true });
      const names = Array.from({ length: n }, (_unused, i) => `${String(1_000_000_000_000 + i)}-0000000001-Stop.json`);
      for (const name of names) writeFileSync(join(home, 'events', name), '{}');
      return names;
    };

    it('drops the oldest events once nobody has drained it for too long, and keeps the most recent', () => {
      const names = backlog(MAX + 1);
      run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}');
      const left = waiting();
      // What was kept, plus the event that has just arrived — the newest of all.
      expect(left).toHaveLength(KEEP + 1);
      expect(left.slice(0, KEEP)).toEqual(names.slice(-KEEP));
      expect(left[KEEP]).toMatch(/-Stop\.json$/);
      expect(readdirSync(join(home, 'events'))).toContain('rejected');
    });

    it('touches nothing while the backlog is under the limit', () => {
      const names = backlog(MAX);
      run('Stop', '{"session_id":"abc","cwd":"/tmp/p"}');
      expect(waiting()).toHaveLength(MAX + 1);
      expect(waiting().slice(0, MAX)).toEqual(names);
    });

    it('still says nothing and exits with 0 while it trims', () => {
      backlog(MAX + 1);
      const res = spawnSync(BRIDGE, ['Stop'], { input: '{"session_id":"abc","cwd":"/tmp/p"}', env: { ...process.env, KOH_VIBE_HOME: home }, encoding: 'utf8' });
      expect([res.status, res.stdout, res.stderr]).toEqual([0, '', '']);
    });
  });
});
