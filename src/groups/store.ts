import { commitMerged, readRaw, withFileQueue } from '../lib/shared-file';
import { emptyGroups, type FiledArtifact, type Group, type GroupsState, parseGroups, serializeGroups } from './model';

/** An unreadable or missing folder listing counts as "empty": the view has to display no matter what. */
export async function readGroups(file: string): Promise<GroupsState> {
  return toState(await readRaw(file));
}

/**
 * Applies `fn` to the folder listing and writes it. The state is re-read **INSIDE**, never held
 * by the caller across an `await`: another window may have filed something in the meantime, and
 * its work must not be overwritten.
 *
 * Two mechanisms, not one — both carried by lib/shared-file.ts, shared with the closed-conversation
 * history (closed/store.ts):
 * 1. `withFileQueue`: two calls on the same file from THIS process never race against each
 *    other.
 * 2. `commitMerged` re-reads right before renaming; if the file has changed since the merge
 *    (ANOTHER window wrote in the meantime), the merge is replayed from the new content
 *    rather than overwriting that change. It holds no lock, so a write landing between that
 *    check and the rename is still lost — see `commitMerged` for the two interleavings.
 */
export function updateGroups(
  file: string,
  fn: (s: GroupsState) => GroupsState | Promise<GroupsState>,
): Promise<GroupsState> {
  return withFileQueue(file, () => updateGroupsOnce(file, fn));
}

async function updateGroupsOnce(
  file: string,
  fn: (s: GroupsState) => GroupsState | Promise<GroupsState>,
): Promise<GroupsState> {
  const before = toState(await readRaw(file));
  const after = await fn(before);
  return commitMerged(file, (latestRaw) => merge(latestRaw, before, after), serializeGroups);
}

function merge(latestRaw: string | undefined, before: GroupsState, after: GroupsState): GroupsState {
  const latest = toState(latestRaw);
  const groups = mergeGroups(latest.groups, before.groups, after.groups);
  // Its own order of artifacts is merged below, never taken as is.
  const { artifactOrder: _ours, sessionMarks: _marks, ...rest } = after;
  const sessionMarks = mergeKeyed(latest.sessionMarks ?? {}, before.sessionMarks ?? {}, after.sessionMarks ?? {}, (was, mark) => was?.color === mark.color && was?.pinned === mark.pinned);
  return {
    ...rest,
    groups,
    assignments: mergeKeyed(latest.assignments, before.assignments, after.assignments, (was, groupId) => was === groupId),
    sessionOrder: mergeKeyed(latest.sessionOrder, before.sessionOrder, after.sessionOrder, sameIds),
    artifacts: mergeArtifacts(latest.artifacts, before.artifacts, after.artifacts, groups),
    ...artifactOrderOf(mergeKeyed(latest.artifactOrder ?? {}, before.artifactOrder ?? {}, after.artifactOrder ?? {}, sameIds), groups),
    ...(Object.keys(sessionMarks).length === 0 ? {} : { sessionMarks }),
  };
}

/** The artifacts' orders, merged folder by folder like the sessions' (21/11): none for a folder gone, and no field at all when empty. */
function artifactOrderOf(orders: Record<string, readonly string[]>, groups: readonly Group[]): { artifactOrder?: Record<string, readonly string[]> } {
  const known = new Set(groups.map((g) => g.id));
  const kept = Object.fromEntries(Object.entries(orders).filter(([id]) => known.has(id)));
  return Object.keys(kept).length === 0 ? {} : { artifactOrder: kept };
}

/**
 * Same three-way rule as the assignments, slug by slug. An artifact whose
 * folder another window has just deleted is dropped rather than left pointing
 * at nothing.
 */
function mergeArtifacts(
  latest: GroupsState['artifacts'],
  before: GroupsState['artifacts'],
  after: GroupsState['artifacts'],
  groups: readonly Group[],
): Record<string, FiledArtifact> {
  const out = mergeKeyed(latest, before, after, (was, filed) => was?.group === filed.group && was.title === filed.title);
  const known = new Set(groups.map((g) => g.id));
  for (const [slug, filed] of Object.entries(out)) {
    if (!known.has(filed.group)) delete out[slug];
  }
  return out;
}

/**
 * The three-way rule every keyed record of the file follows, entry by entry
 * and never in bulk — filing into one folder must not erase the order another
 * window has just set in a different one: what our edit
 * changed — `same` says whether an entry did not — is ours, what it did not
 * comes from the freshest state `latest`, and what we removed stays removed.
 * A changed entry is deleted and set again, so that it lands at the end of
 * the record: the artifacts' order within a folder is the order of their keys.
 */
function mergeKeyed<V>(
  latest: Readonly<Record<string, V>>,
  before: Readonly<Record<string, V>>,
  after: Readonly<Record<string, V>>,
  same: (was: V | undefined, now: V) => boolean,
): Record<string, V> {
  const out: Record<string, V> = { ...latest };
  for (const [key, value] of Object.entries(after)) {
    if (!same(before[key], value)) {
      delete out[key];
      out[key] = value;
    }
  }
  for (const key of Object.keys(before)) {
    if (after[key] === undefined) delete out[key];
  }
  return out;
}

function toState(raw: string | undefined): GroupsState {
  return raw === undefined ? emptyGroups() : parseGroups(raw);
}

/**
 * What a folder carries and a window can modify. `order` is deliberately NOT
 * here: it is positional, not an attribute — listing it would make every
 * folder of a reorder count as edited, and `applyEdit` would then push OUR
 * name over a rename another window had just made. Where the sequence goes is
 * decided by `sequence()` below.
 */
function sameAttributes(a: Group, b: Group): boolean {
  return a.name === b.name && a.color === b.color;
}

/**
 * Applies our edit's attributes onto the freshest folder. A removed color
 * removes the key rather than writing `undefined` — same rule as
 * `setGroupColor` (model.ts), so that a round trip through the file does not
 * leave a dead key behind.
 */
function applyEdit(target: Group, edit: Group): Group {
  const { color: _color, ...rest } = target;
  const merged: Group = { ...rest, name: edit.name };
  if (edit.color !== undefined) merged.color = edit.color;
  return merged;
}

function mergeGroups(latest: readonly Group[], before: readonly Group[], after: readonly Group[]): Group[] {
  const added = after.filter((g) => !before.some((b) => b.id === g.id));
  const removed = new Set(before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.id));
  // The kept folders come from `latest` — the freshest state, which may hold
  // another window's work — and receive from OUR edit only the attributes it
  // actually changed. Propagating only the name, as this code used to do,
  // silently lost every other attribute: a color that had been set would
  // vanish on write. `sameAttributes` is therefore the list — to be kept up
  // to date — of what a folder carries and a window can modify.
  const edited = new Map(
    after.filter((a) => before.some((b) => b.id === a.id && !sameAttributes(b, a))).map((a) => [a.id, a] as const),
  );
  const kept = latest
    .filter((g) => !removed.has(g.id))
    .map((g) => {
      const edit = edited.get(g.id);
      return edit === undefined ? g : applyEdit(g, edit);
    });
  const merged = [...kept, ...added.filter((g) => !kept.some((k) => k.id === g.id))];
  return sequence(merged, before, after).map((g, i) => ({ ...g, order: i }));
}

/**
 * The order the merged folders end up in.
 *
 * Same three-way rule as every attribute: what our edit changed is ours, what
 * it did not comes from the freshest state. Renaming a folder must not drag
 * our own idea of the sequence over a reorder another window has just made —
 * so the sequence only becomes ours when we actually moved something.
 *
 * Without this, `order` was renumbered straight from the position in `latest`,
 * which made a reorder impossible to persist no matter what the caller did.
 */
function sequence(merged: readonly Group[], before: readonly Group[], after: readonly Group[]): Group[] {
  const ours = after.map((g) => g.id);
  const theirs = before.map((g) => g.id);
  if (ours.length === theirs.length && ours.every((id, i) => id === theirs[i])) return [...merged];
  const rank = new Map(ours.map((id, i) => [id, i] as const));
  const at = (g: Group): number => rank.get(g.id) ?? Number.MAX_SAFE_INTEGER;
  // Folders we never saw — created by another window while we were moving ours
  // — go to the end rather than being interleaved at a position our sequence
  // says nothing about.
  return [...merged].sort((a, b) => at(a) - at(b));
}

function sameIds(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
