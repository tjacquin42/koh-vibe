import { describe, expect, it } from 'vitest';
import { shortLived } from '../src/lib/short-lived';

describe('shortLived — a reading kept for a moment', () => {
  const counted = () => {
    let reads = 0;
    const clock = { now: 1_000 };
    const read = shortLived(async () => (reads += 1), 1_500, () => clock.now);
    return { read, clock, reads: () => reads };
  };

  it('is read once for everyone who asks within the moment, and again after it', async () => {
    const { read, clock, reads } = counted();
    expect(await Promise.all([read(), read(), read()])).toEqual([1, 1, 1]);
    clock.now += 1_499;
    expect(await read()).toBe(1);
    clock.now += 1;
    expect(await read()).toBe(2);
    expect(reads()).toBe(2);
  });

  it('is read anew for whoever cannot do with a reading a moment old, and that one is then the one kept', async () => {
    const { read, reads } = counted();
    await read();
    expect(await read(true)).toBe(2);
    expect(await read()).toBe(2);
    expect(reads()).toBe(2);
  });

  it('does not keep a reading that failed', async () => {
    let fail = true;
    const read = shortLived(
      async () => {
        if (fail) throw new Error('ps is gone');
        return 'table';
      },
      1_500,
      () => 1_000,
    );
    await expect(read()).rejects.toThrow('ps is gone');
    fail = false;
    expect(await read()).toBe('table');
  });
});
