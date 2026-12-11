import { describe, expect, it } from 'vitest';
import { itemToFocus } from '../src/components/organisms/ContextMenu';

describe('the right-click menu’s keyboard', () => {
  it('goes down and up through the items, round the ends', () => {
    expect(itemToFocus('ArrowDown', 0, 3)).toBe(1);
    expect(itemToFocus('ArrowDown', 2, 3)).toBe(0);
    expect(itemToFocus('ArrowUp', 2, 3)).toBe(1);
    expect(itemToFocus('ArrowUp', 0, 3)).toBe(2);
  });

  it('goes to the first and the last with Home and End', () => {
    expect(itemToFocus('Home', 2, 4)).toBe(0);
    expect(itemToFocus('End', 0, 4)).toBe(3);
  });

  it('starts from the ends when no item has the focus yet: down to the first, up to the last', () => {
    expect(itemToFocus('ArrowDown', -1, 3)).toBe(0);
    expect(itemToFocus('ArrowUp', -1, 3)).toBe(2);
  });

  it('leaves every other key, and an empty menu, alone', () => {
    expect(itemToFocus('a', 0, 3)).toBeUndefined();
    expect(itemToFocus('Tab', 0, 3)).toBeUndefined();
    expect(itemToFocus('ArrowDown', -1, 0)).toBeUndefined();
  });
});
