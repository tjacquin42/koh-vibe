import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * What was said about a key, each for its own time: a notice goes `ms` after
 * the last time it was set for its key — a second one never inherits the first
 * one's clock and goes early — or at once when it is cleared.
 */
export function useNotices<V>(ms: number): { notices: ReadonlyMap<string, V>; show(key: string, notice: V): void; clear(key: string): void } {
  const [notices, setNotices] = useState<ReadonlyMap<string, V>>(() => new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const clear = useCallback((key: string): void => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    setNotices((all) => {
      if (!all.has(key)) return all;
      const next = new Map(all);
      next.delete(key);
      return next;
    });
  }, []);
  const show = useCallback(
    (key: string, notice: V): void => {
      clearTimeout(timers.current.get(key));
      timers.current.set(key, setTimeout(() => clear(key), ms));
      setNotices((all) => new Map(all).set(key, notice));
    },
    [ms, clear],
  );
  useEffect(() => {
    const open = timers.current;
    return () => open.forEach((timer) => clearTimeout(timer));
  }, []);
  return { notices, show, clear };
}
