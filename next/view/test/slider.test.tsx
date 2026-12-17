import { describe, expect, it, vi } from 'vitest';
import { Slider } from '../src/components/molecules/Slider';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

describe('Slider', () => {
  const draw = () => {
    const onMove = vi.fn<(v: number) => void>();
    const onCommit = vi.fn();
    const m = new Mounted(() => <Slider label="Volume" value={40} shown="40 %" range={{ min: 0, max: 100 }} step={5} onMove={onMove} onCommit={onCommit} />);
    return { m, input: m.find((n) => n.tag === 'input'), onMove, onCommit };
  };

  it('moves with the number under the thumb', () => {
    const { m, input, onMove } = draw();
    m.fire(input, 'onChange', { target: { value: '65' } });
    expect(onMove).toHaveBeenCalledWith(65);
    expect(input.props['step']).toBe(5);
  });

  it('is let go once for one move, however many of release, key-up and blur follow — a pointer let go ends in a blur', () => {
    const { m, input, onCommit } = draw();
    m.fire(input, 'onChange', { target: { value: '65' } });
    m.fire(input, 'onPointerUp');
    m.fire(input, 'onKeyUp');
    m.fire(input, 'onBlur');
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when it was only focused and left', () => {
    const { m, input, onCommit } = draw();
    m.fire(input, 'onBlur');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('is let go again after the next move', () => {
    const { m, input, onCommit } = draw();
    m.fire(input, 'onChange', { target: { value: '65' } });
    m.fire(input, 'onPointerUp');
    m.fire(input, 'onChange', { target: { value: '70' } });
    m.fire(input, 'onKeyUp');
    expect(onCommit).toHaveBeenCalledTimes(2);
  });
});
