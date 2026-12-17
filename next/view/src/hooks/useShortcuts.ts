import { useEffect, useRef } from 'react';
import { onShortcut } from '../lib/shortcuts';

/**
 * Runs the handler of `map` for each key sent out (lib/shortcuts.ts) while
 * `on`, and says the key was taken. The listener is set once; it always runs
 * the handlers of the last draw.
 */
export function useShortcuts(map: Readonly<Record<string, () => void>>, on = true): void {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    if (!on) return;
    return onShortcut((key) => {
      const run = latest.current[key];
      if (run === undefined) return false;
      run();
      return true;
    });
  }, [on]);
}
