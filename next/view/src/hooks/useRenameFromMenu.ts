import { useEffect, useId, useRef } from 'react';
import { registerRenamer } from '../lib/menu-step';

/**
 * Lets the right-click's « Rename… » turn this row's title into its field
 * (17/12, lib/menu-step.ts): the key goes in the row's `data-kv-menu`, as
 * `kvnRow`.
 */
export function useRenameFromMenu(start: () => void): string {
  const key = useId();
  const latest = useRef(start);
  latest.current = start;
  useEffect(() => registerRenamer(key, () => latest.current()), [key]);
  return key;
}
