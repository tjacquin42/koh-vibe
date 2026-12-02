import { describe, expect, it } from 'vitest';
import { opensDown } from '../src/lib/place';

describe('opensDown', () => {
  it('opens downwards when the box fits below, even when there is more room above', () => {
    expect(opensDown(100, 120, 400)).toBe(true);
    expect(opensDown(100, 100, 400)).toBe(true);
  });

  it('opens upwards when it does not fit below and there is more room above', () => {
    expect(opensDown(100, 99, 400)).toBe(false);
  });

  it('keeps the bigger side when it fits on neither: it scrolls inside', () => {
    expect(opensDown(500, 300, 200)).toBe(true);
    expect(opensDown(500, 200, 300)).toBe(false);
  });
});
