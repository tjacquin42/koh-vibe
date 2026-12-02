import { describe, expect, it, vi } from 'vitest';
import { inLowerHalf, leftBox, startDrag } from '../src/lib/dnd';

describe('dragging by hand', () => {
  it('starts a move that carries the label — Firefox starts no drag without data', () => {
    const dataTransfer = { effectAllowed: 'none' as DataTransfer['effectAllowed'], setData: vi.fn() };
    startDrag({ dataTransfer }, 'Release plan');
    expect(dataTransfer.effectAllowed).toBe('move');
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'Release plan');
  });

  it('has left a box when the pointer goes outside it or out of the page, not when it goes onto one of its children', () => {
    const box = (inside: boolean) => ({ contains: () => inside });
    expect(leftBox({ relatedTarget: new EventTarget(), currentTarget: box(false) })).toBe(true);
    expect(leftBox({ relatedTarget: null, currentTarget: box(false) })).toBe(true);
    expect(leftBox({ relatedTarget: new EventTarget(), currentTarget: box(true) })).toBe(false);
  });

  it('drops on the lower side of a row from its middle on', () => {
    const row = (clientY: number) => ({ clientY, currentTarget: { getBoundingClientRect: () => ({ top: 100, height: 20 }) } });
    expect(inLowerHalf(row(105))).toBe(false);
    expect(inLowerHalf(row(110))).toBe(false);
    expect(inLowerHalf(row(111))).toBe(true);
  });
});
