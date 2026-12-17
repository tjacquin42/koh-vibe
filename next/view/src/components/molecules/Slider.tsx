import { useRef } from 'react';
import { cx } from '../../lib/cx';

/**
 * A setting moved along a track, in a settings row: the figure it stands at
 * under its name. It moves freely and is let go once — `onCommit` for the
 * write; a double-click, where `onReset` is given, puts it back.
 *
 * Letting go is heard three ways — the pointer, the key, the focus leaving —
 * and a single gesture raises two or three of them: only the first after a
 * move counts, or the setting would be written twice.
 */
export function Slider({
  label,
  disabled = false,
  value,
  shown,
  range,
  step = 1,
  track,
  onMove,
  onCommit,
  onReset,
}: {
  label: string;
  disabled?: boolean;
  value: number;
  shown: string;
  range: { min: number; max: number };
  step?: number;
  /** A styled track (`trange-…`); without one the browser draws its own. */
  track?: string;
  onMove(v: number): void;
  onCommit(): void;
  onReset?(): void;
}) {
  const moved = useRef(false);
  const letGo = (): void => {
    if (!moved.current) return;
    moved.current = false;
    onCommit();
  };
  return (
    <label className="set-row tslider">
      <span className="set-l">
        <b>{label}</b>
        <span className="sub mono">{shown}</span>
      </span>
      <input
        type="range"
        className={track === undefined ? undefined : cx('trange', track)}
        min={range.min}
        max={range.max}
        step={step}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          moved.current = true;
          onMove(Number(e.target.value));
        }}
        onPointerUp={letGo}
        onKeyUp={letGo}
        onBlur={letGo}
        onDoubleClick={onReset}
      />
    </label>
  );
}
