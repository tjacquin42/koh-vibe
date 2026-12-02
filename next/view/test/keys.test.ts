import { describe, expect, it } from 'vitest';
import { uniqueKeys } from '../src/lib/keys';

describe('uniqueKeys', () => {
  it('keeps an item’s key when another arrives at the front — what an index cannot do', () => {
    const before = uniqueKeys(['b', 'a']);
    const after = uniqueKeys(['c', 'b', 'a']);
    expect(after.slice(1)).toEqual(before);
  });

  it('tells items that are the same to the letter apart, and leaves the first as it is', () => {
    expect(uniqueKeys(['x', 'y', 'x', 'x'])).toEqual(['x', 'y', 'x#1', 'x#2']);
  });

  it('keeps the keys of a list with no duplicate as they were built', () => {
    expect(uniqueKeys(['a', 'b'])).toEqual(['a', 'b']);
    expect(uniqueKeys([])).toEqual([]);
  });
});
