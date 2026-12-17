/**
 * A reading that costs something — a `ps` of the machine, a listing — kept
 * for `ms`: everyone who asks within that moment gets the same one, the one
 * under way included. `fresh` reads anew, for whoever is about to act on it.
 * A reading that failed is not kept.
 */
export function shortLived<T>(read: () => Promise<T>, ms: number, now: () => number = Date.now): (fresh?: boolean) => Promise<T> {
  let last: { at: number; value: Promise<T> } | undefined;
  return (fresh = false) => {
    const at = now();
    if (!fresh && last !== undefined && at - last.at < ms) return last.value;
    const value = read();
    const mine = { at, value };
    last = mine;
    value.catch(() => {
      if (last === mine) last = undefined;
    });
    return value;
  };
}
