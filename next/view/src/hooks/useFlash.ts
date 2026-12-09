import { useCallback, useEffect, useRef, useState } from 'react';

/** How long what just landed is marked: the time for the list to come back with it, and for its motion to play. */
export const LANDED_MS = 1_500;
/** How long an artifact's row says which folder of conversations it was just filed in. */
export const FILED_MS = 2_200;

/**
 * A value that shows for a moment and goes by itself — where something just
 * landed, where it was just filed, a toast. `flash` again before it has gone
 * starts the moment over, so an earlier one never cuts the later one short;
 * `clear` takes it away at once.
 */
export function useFlash<T>(ms: number): [T | undefined, (value: T) => void, () => void] {
  const [value, setValue] = useState<T | undefined>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = useCallback(
    (next: T): void => {
      setValue(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setValue(undefined), ms);
    },
    [ms],
  );
  const clear = useCallback((): void => {
    clearTimeout(timer.current);
    setValue(undefined);
  }, []);
  return [value, flash, clear];
}
