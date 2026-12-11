import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { descendantsOf, parseElapsed, parsePs, snapshot, tableOf } from '../src/process/scan';

// Replaced outright: no test here wants the real `ps`.
const { execFileMock } = vi.hoisted(() => ({ execFileMock: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: execFileMock }));

const PS = [
  '  501     1     02:13:07    4200 0.0 /sbin/launchd',
  '83287 93151        02:13  223744 0.0 /path/to/claude --output-format stream-json',
  '83297 83287        02:13   17968 0.0 /opt/homebrew/bin/uv tool uvx alpaca-mcp-server',
  '83325 83297        02:13   40100 0.0 /Users/jack/.cache/uv/bin/python -m alpaca_mcp',
  "85171 83287           42    3344 0.0 /bin/zsh -c source /Users/jack/.claude/shell-snapshots/snap.sh && eval 'pnpm dev'",
  '85179 85171           42  210000 0.0 node vite',
  '90000 93151        01:00    5000 0.0 /some/other/session',
].join('\n');

describe('parsePs', () => {
  it('reads the four numeric columns and keeps the rest as the command', () => {
    const rows = parsePs(PS);
    expect(rows).toHaveLength(7);
    expect(rows[1]).toEqual({
      pid: 83287,
      ppid: 93151,
      elapsed: 133,
      rss: 223744, cpu: 0,
      command: '/path/to/claude --output-format stream-json',
    });
  });

  it('keeps the spaces inside a command line', () => {
    const rows = parsePs('12 1 5 100 0.0 node vite --port 3000');
    expect(rows[0]?.command).toBe('node vite --port 3000');
  });

  it('decodes the octal escapes ps puts in place of control characters', () => {
    // `ps` never emits a raw newline or tab inside a command: it writes them as
    // three-digit octal escapes, which is why a multi-line command still
    // occupies exactly one line of output.
    const rows = parsePs('12 1 5 100 0.0 sh -c echo a\\012echo b\\011tabbed\\015');
    expect(rows[0]?.command).toBe('sh -c echo a\necho b\ttabbed\r');
  });

  it('decodes only the three escapes that mean something in a command', () => {
    // \101 is "A" and \134 is a backslash. Decoding those would rewrite
    // ordinary text for no gain, and \134 in particular would let one escape
    // turn into another on a second pass.
    const rows = parsePs('12 1 5 100 0.0 printf a\\101b\\134c');
    expect(rows[0]?.command).toBe('printf a\\101b\\134c');
  });

  it('still reads a decoded command as ONE row', () => {
    // The decoding happens after the line is split into columns, never before:
    // turning \012 into a newline first would cut this command in two and lose
    // its tail, or worse, parse the tail as another process.
    const rows = parsePs('12 1 5 100 0.0 sh -c echo a\\012echo b\n13 1 5 100 0.0 second');
    expect(rows).toHaveLength(2);
    expect(rows[1]?.command).toBe('second');
  });

  it('reads the processor each takes, in percent of one core — with a comma for the decimals too', () => {
    expect(parsePs('12 1 5 100 37.5 node vite\n13 1 5 100 250,0 cc\n').map((r) => r.cpu)).toEqual([37.5, 250]);
  });

  it('ignores a line missing a column rather than throwing', () => {
    expect(parsePs('garbage\n\n  12 34\n')).toEqual([]);
  });

  it('survives an empty listing', () => {
    expect(parsePs('')).toEqual([]);
  });
});

describe('parseElapsed', () => {
  it('reads the three shapes ps uses', () => {
    expect(parseElapsed('42')).toBe(42);
    expect(parseElapsed('01:20')).toBe(80);
    expect(parseElapsed('02:13:07')).toBe(7987);
    expect(parseElapsed('3-02:13:07')).toBe(267_187);
  });

  it('is zero for anything unreadable, never NaN', () => {
    expect(parseElapsed('')).toBe(0);
    expect(parseElapsed('later')).toBe(0);
  });
});

describe('tableOf', () => {
  it('lists the children of each parent, oldest first', () => {
    // Pids grow, so ordering by pid is ordering by age — and it is done once
    // here rather than on every walk.
    const table = tableOf(parsePs(['30 1 5 100 0.0 c', '10 1 5 100 0.0 a', '20 1 5 100 0.0 b'].join('\n')));
    expect(table.children.get(1)?.map((p) => p.pid)).toEqual([10, 20, 30]);
  });

  it('finds a row by pid', () => {
    const table = tableOf(parsePs(PS));
    expect(table.byPid.get(85_179)?.command).toBe('node vite');
    expect(table.byPid.get(4242)).toBeUndefined();
  });

  it('keeps a process that claims itself as its parent out of every child list', () => {
    // The degenerate cycle, cut where the table is built rather than in each
    // walk. The row itself is still known: it can be looked up, not walked.
    const table = tableOf(parsePs(['10 10 5 100 0.0 self'].join('\n')));
    expect(table.children.get(10)).toBeUndefined();
    expect(table.byPid.get(10)?.command).toBe('self');
  });

  it('keeps the rows it was built from', () => {
    const rows = parsePs(PS);
    expect(tableOf(rows).rows).toBe(rows);
  });
});

describe('descendantsOf', () => {
  it('walks the whole subtree, depth first, and carries the depth', () => {
    const found = descendantsOf(tableOf(parsePs(PS)), 83287);
    expect(found.map((p) => [p.pid, p.depth])).toEqual([
      [83297, 0],
      [83325, 1],
      [85171, 0],
      [85179, 1],
    ]);
  });

  it('leaves out what belongs to another session', () => {
    expect(descendantsOf(tableOf(parsePs(PS)), 83287).map((p) => p.pid)).not.toContain(90_000);
  });

  it('is empty for a pid that launched nothing', () => {
    expect(descendantsOf(tableOf(parsePs(PS)), 85_179)).toEqual([]);
  });

  it('is empty for a pid nobody reported', () => {
    expect(descendantsOf(tableOf(parsePs(PS)), 4242)).toEqual([]);
  });

  it('does not loop forever when a process claims itself as its parent', () => {
    const rows = parsePs(['10 10 5 100 0.0 self', '11 10 5 100 0.0 child'].join('\n'));
    expect(descendantsOf(tableOf(rows), 10).map((p) => p.pid)).toEqual([11]);
  });

  it('does not loop forever on a cycle between two processes', () => {
    const rows = parsePs(['10 11 5 100 0.0 a', '11 10 5 100 0.0 b'].join('\n'));
    expect(descendantsOf(tableOf(rows), 10).map((p) => p.pid)).toEqual([11]);
  });
});

describe('snapshot', () => {
  type Done = (err: Error | null, stdout: string, stderr: string) => void;
  const psAnswers = (err: Error | null, stdout: string): void => {
    execFileMock.mockImplementation((_command: string, _args: readonly string[], _options: unknown, done: Done) => {
      done(err, stdout, '');
      return {} as ChildProcess;
    });
  };
  afterEach(() => {
    execFileMock.mockReset();
  });

  it('asks ps for the six columns, command last and no headers, with the timeout it is given', async () => {
    psAnswers(null, '');
    await snapshot(750);
    expect(execFileMock.mock.calls[0]?.slice(0, 3)).toEqual([
      'ps',
      ['-axo', 'pid=,ppid=,etime=,rss=,pcpu=,command='],
      expect.objectContaining({ timeout: 750 }),
    ]);
  });

  it('tables what ps printed', async () => {
    psAnswers(null, '100 1 10 1000 0.0 /path/to/claude\n');
    expect((await snapshot()).byPid.get(100)?.command).toBe('/path/to/claude');
  });

  it('is an empty table, never a rejection, when ps fails and printed nothing', async () => {
    psAnswers(new Error('spawn ps ENOENT'), '');
    expect((await snapshot()).rows).toEqual([]);
  });

  it('keeps what ps printed before it failed — killed at the timeout, or exiting non-zero', async () => {
    psAnswers(new Error('timed out'), '100 1 10 1000 0.0 /path/to/claude\n200 100 10 1000 0.0 node vite\n');
    expect((await snapshot()).rows.map((r) => r.pid)).toEqual([100, 200]);
  });
});
