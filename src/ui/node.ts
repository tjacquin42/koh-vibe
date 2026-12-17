import { isRecord } from '../lib/json';

/**
 * What a row of a tree holds under `holder`, when the row is of `kind`.
 *
 * VSCode hands a command the tree element as it is — never a `TreeItem` —
 * and the new views forge a row of the same shape: anything at all as far as
 * the types go. Read field by field, never cast.
 */
export function heldBy(node: unknown, kind: string, holder: string): Record<string, unknown> | undefined {
  if (!isRecord(node) || node['kind'] !== kind) return undefined;
  const held = node[holder];
  return isRecord(held) ? held : undefined;
}

/** The string a row of `kind` carries as `holder.key` — the id of what the row stands for. */
export function textOfNode(node: unknown, kind: string, holder: string, key: string): string | undefined {
  const value = heldBy(node, kind, holder)?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** A process id as a row carries it: what ends up in a `kill` is a positive integer, or nothing. */
export function pidOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}
