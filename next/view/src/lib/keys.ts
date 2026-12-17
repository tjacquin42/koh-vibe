/**
 * Keys for a list that has no ids and grows at its front — the activity
 * feed, a sheet's tool calls, the latest first. Built from the index, a key
 * changes for every item each time one arrives and React draws them all
 * anew; built from what an item is, it stays. Items that are the same to the
 * letter (a tool called twice in a millisecond) are told apart by their rank.
 */
export function uniqueKeys(bases: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return bases.map((base) => {
    const rank = seen.get(base) ?? 0;
    seen.set(base, rank + 1);
    return rank === 0 ? base : `${base}#${rank}`;
  });
}
