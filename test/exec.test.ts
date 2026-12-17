import { describe, expect, it } from 'vitest';
import { execText } from '../src/lib/exec';

const node = process.execPath;

describe('execText: what a command wrote, and whether it ended well — never a rejection', () => {
  it('gives what the command wrote when it ends well', async () => {
    expect(await execText(node, ['-e', 'process.stdout.write("hello")'])).toEqual({ ok: true, stdout: 'hello' });
  });

  it('keeps what a command wrote before it ended badly: some say the most that way', async () => {
    expect(await execText(node, ['-e', 'process.stdout.write("partial"); process.exit(3)'])).toEqual({ ok: false, stdout: 'partial' });
  });

  it('answers a command that does not exist, rather than throwing', async () => {
    expect(await execText('/no/such/command', [])).toEqual({ ok: false, stdout: '' });
  });

  it('gives up on a command that takes longer than it is given', async () => {
    const started = Date.now();
    const out = await execText(node, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 200 });
    expect(out.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
