import { useEffect, useRef } from 'react';
import { shortcutOf } from '../lib/shortcuts';

/**
 * Listens for the keys of `map` on the page while `on` (lib/shortcuts.ts):
 * the one pressed runs, and does nothing else. The listener is set once; it
 * always runs the handlers of the last draw.
 */
export function useShortcuts(map: Readonly<Record<string, () => void>>, on = true): void {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    if (!on) return;
    const down = (e: KeyboardEvent): void => {
      const key = shortcutOf(e);
      const run = key === undefined ? undefined : latest.current[key];
      if (run === undefined) return;
      e.preventDefault();
      run();
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [on]);
}
