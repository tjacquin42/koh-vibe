/**
 * What the host and the view both read is only usable as an object — never
 * an array, never `null`. Its own copy on purpose: this folder is all the
 * view shares with the host, and it imports nothing from the engine
 * (src/lib/json.ts holds the same predicate for the other side).
 */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
