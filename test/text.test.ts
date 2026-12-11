import { describe, expect, it } from 'vitest';
import { cutShort, firstLine } from '../src/lib/text';

describe('cutShort', () => {
  it('leaves alone what fits, to the very character', () => {
    expect(cutShort('abcde', 5)).toBe('abcde');
    expect(cutShort('', 5)).toBe('');
  });

  it('cuts what does not, the mark of the cut counted in the length', () => {
    expect(cutShort('abcdef', 5)).toBe('abcd…');
    expect(cutShort('abcdef', 5)).toHaveLength(5);
  });
});

describe('firstLine — what a row shows of a text', () => {
  it('is its first line that says something, whitespace folded', () => {
    expect(firstLine('\n  \n  Corrige   le\tbuild \nla suite', 80)).toBe('Corrige le build');
  });

  it('is cut short', () => {
    expect(firstLine('x'.repeat(200), 80)).toBe(`${'x'.repeat(79)}…`);
  });

  it('is nothing for a text that says nothing', () => {
    expect(firstLine('', 80)).toBeUndefined();
    expect(firstLine('  \n\t\n', 80)).toBeUndefined();
  });
});
