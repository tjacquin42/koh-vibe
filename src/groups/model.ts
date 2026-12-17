import * as vscode from 'vscode';
import { isRecord, parseRecord, trimmedText } from '../lib/json';
import { isSlug } from '../artifacts/model';

export interface Group {
  id: string;
  name: string;
  order: number;
  /**
   * A color identifier, neutral and stable (« blue », « green »…), never a
   * translated label nor a theme value: the file is shared between
   * editors and has to survive a palette change as well as a language
   * change. The mapping to an actual color lives in ui/colors.ts, and an
   * unknown value shows up there without a color instead of breaking the
   * view.
   */
  color?: string;
}

/**
 * A claude.ai artifact filed in a folder of the Sessions view, beside its
 * conversations. The title is a snapshot taken when it was filed: the
 * artifacts listing is only read while its own view is open, and the row has
 * to read as something even when that view has never been opened.
 */
export interface FiledArtifact {
  group: string;
  title: string;
}

/** A conversation's own marks: a colour of the folders' palette, a pin. An empty one is never kept. */
export interface SessionMark {
  color?: string;
  pinned?: true;
}

export interface GroupsState {
  groups: readonly Group[];
  assignments: Readonly<Record<string, string>>;
  /**
   * The order chosen by hand, folder by folder. A missing key means
   * « no order chosen »: the folder then falls back to the dashboard's
   * sort (status, then freshness). As soon as an order exists, it rules,
   * and the sessions it does not name come after.
   *
   * The `UNFILED` key (empty string) designates « Unfiled »: `parseGroups`
   * refuses any empty identifier, so no real folder can claim it.
   */
  sessionOrder: Readonly<Record<string, readonly string[]>>;
  /**
   * The artifacts filed in a folder, by slug. Insertion order is the order
   * they show in: filing one again moves it to the end of its folder.
   */
  artifacts: Readonly<Record<string, FiledArtifact>>;
  /**
   * The artifacts of a folder in the order they were dragged into (21/11),
   * by folder id. Those it does not name come after, in the order they were
   * filed — a page filed later lands at the end. Absent, and not written,
   * until one is dragged.
   */
  artifactOrder?: Readonly<Record<string, readonly string[]>>;
  /**
   * What the user set on a conversation itself (17/12), by session id: its
   * colour, and whether it is pinned at the top of its folder. Kept for
   * conversations that left the list, as their order is: one resumed months
   * later comes back as it was. Absent, and not written, while none has any.
   */
  sessionMarks?: Readonly<Record<string, SessionMark>>;
  /** Fields of the file we do not know: preserved as is on write. */
  unknown: Readonly<Record<string, unknown>>;
}

/**
 * The top-level fields this file is made of: read here, and so neither
 * preserved as `unknown` nor written back blindly. `sessionSounds` is the one
 * that is named without being read: versions up to 1.5 kept a sound per
 * conversation there (and one per folder, on the folder itself), and the two
 * chimes are fixed now — it is dropped at the next write rather than carried
 * along as a dead key.
 */
const KNOWN = new Set(['version', 'groups', 'assignments', 'sessionOrder', 'sessionSounds', 'artifacts', 'artifactOrder', 'sessionMarks']);

/** The order key for « Unfiled ». */
const UNFILED = '';

export function emptyGroups(): GroupsState {
  return { groups: [], assignments: {}, sessionOrder: {}, artifacts: {}, unknown: {} };
}

/** `undefined` (« Unfiled ») and the empty string designate the same bucket. */
function orderKey(groupId: string | undefined): string {
  return groupId ?? UNFILED;
}


/** Unreadable data means « no sorting »: the view must render no matter what. */
export function parseGroups(raw: string): GroupsState {
  const root = parseRecord(raw);
  if (root === undefined) return emptyGroups();

  const groups: Group[] = [];
  const seenIds = new Set<string>();
  const rawGroups = root['groups'];
  if (Array.isArray(rawGroups)) {
    for (const [i, g] of rawGroups.entries()) {
      if (!isRecord(g)) continue;
      const id = trimmedText(g['id']);
      const label = trimmedText(g['name']);
      if (id === undefined || label === undefined) continue;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const order = typeof g['order'] === 'number' && Number.isFinite(g['order']) ? g['order'] : i;
      const color = trimmedText(g['color']);
      const group: Group = { id, name: label, order };
      if (color !== undefined) group.color = color;
      groups.push(group);
    }
  }
  groups.sort((a, b) => a.order - b.order);

  const ids = new Set(groups.map((g) => g.id));
  const assignments: Record<string, string> = {};
  const rawAssignments = root['assignments'];
  if (isRecord(rawAssignments)) {
    for (const [sessionId, groupId] of Object.entries(rawAssignments)) {
      if (typeof groupId === 'string' && ids.has(groupId)) assignments[sessionId] = groupId;
    }
  }

  // An order is a list of session identifiers, nothing else: a malformed
  // entry is ignored rather than bringing down the whole read. Identifiers
  // that match nothing are NOT filtered out here — a session can be
  // momentarily absent (a window that has not yet read the spool, an
  // editor in the process of resuming it) and find its place again later.
  // Nothing ever sweeps these entries away: a conversation reopened
  // months later comes back to its folder, and an entry weighs a few
  // bytes.
  const sessionOrder: Record<string, readonly string[]> = {};
  const rawOrder = root['sessionOrder'];
  if (isRecord(rawOrder)) {
    for (const [groupId, ids] of Object.entries(rawOrder)) {
      if (!Array.isArray(ids)) continue;
      const clean = ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
      if (clean.length > 0) sessionOrder[groupId] = clean;
    }
  }

  // Same rule as the assignments: an artifact filed in a folder that no
  // longer exists is not filed anywhere. A slug that is not one is dropped —
  // it ends up in a URL, and as a key of a plain object.
  const artifacts: Record<string, FiledArtifact> = {};
  const rawArtifacts = root['artifacts'];
  if (isRecord(rawArtifacts)) {
    for (const [slug, entry] of Object.entries(rawArtifacts)) {
      if (!isSlug(slug) || !isRecord(entry)) continue;
      const group = entry['group'];
      if (typeof group !== 'string' || !ids.has(group)) continue;
      const title = entry['title'];
      artifacts[slug] = { group, title: typeof title === 'string' ? title : '' };
    }
  }

  // Slugs only, for folders that exist; an order naming a page no longer filed there is harmless — it is read against the folder.
  const artifactOrder: Record<string, readonly string[]> = {};
  const rawArtifactOrder = root['artifactOrder'];
  if (isRecord(rawArtifactOrder)) {
    for (const [groupId, slugs] of Object.entries(rawArtifactOrder)) {
      if (!ids.has(groupId) || !Array.isArray(slugs)) continue;
      const clean = [...new Set(slugs.filter((slug): slug is string => isSlug(slug)))];
      if (clean.length > 0) artifactOrder[groupId] = clean;
    }
  }

  // A mark is a colour name and a `true` pin, nothing else: a malformed one is dropped, never guessed.
  const sessionMarks: Record<string, SessionMark> = {};
  const rawMarks = root['sessionMarks'];
  if (isRecord(rawMarks)) {
    for (const [sessionId, entry] of Object.entries(rawMarks)) {
      if (sessionId.length === 0 || !isRecord(entry)) continue;
      const mark = cleanMark({ color: trimmedText(entry['color']), pinned: entry['pinned'] === true });
      if (mark !== undefined) sessionMarks[sessionId] = mark;
    }
  }

  const unknown: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(root)) if (!KNOWN.has(k)) unknown[k] = v;

  const state: GroupsState = { groups, assignments, sessionOrder, artifacts, unknown };
  return {
    ...state,
    ...(Object.keys(artifactOrder).length === 0 ? {} : { artifactOrder }),
    ...(Object.keys(sessionMarks).length === 0 ? {} : { sessionMarks }),
  };
}

/** A mark with only what is set in it; `undefined` when nothing is. */
function cleanMark(m: { color: string | undefined; pinned: boolean }): SessionMark | undefined {
  if (m.color === undefined && !m.pinned) return undefined;
  return { ...(m.color === undefined ? {} : { color: m.color }), ...(m.pinned ? { pinned: true as const } : {}) };
}

export function sessionMarkOf(s: GroupsState, sessionId: string): SessionMark | undefined {
  return s.sessionMarks?.[sessionId];
}

/** Sets a conversation's mark, dropping it — and the whole field — once it is empty. */
function withMark(s: GroupsState, sessionId: string, edit: (was: SessionMark) => { color: string | undefined; pinned: boolean }): GroupsState {
  const { sessionMarks: before, ...rest } = s;
  const { [sessionId]: was, ...others } = before ?? {};
  const mark = cleanMark(edit(was ?? {}));
  const sessionMarks = mark === undefined ? others : { ...others, [sessionId]: mark };
  return Object.keys(sessionMarks).length === 0 ? rest : { ...rest, sessionMarks };
}

/** `undefined` takes the colour away — a choice, as for a folder (`setGroupColor`). */
export function setSessionColor(s: GroupsState, sessionId: string, color: string | undefined): GroupsState {
  return withMark(s, sessionId, (was) => ({ color, pinned: was.pinned === true }));
}

export function setSessionPinned(s: GroupsState, sessionId: string, pinned: boolean): GroupsState {
  return withMark(s, sessionId, (was) => ({ color: was.color, pinned }));
}

export function serializeGroups(s: GroupsState): string {
  const body = {
    ...s.unknown,
    version: 1,
    groups: s.groups,
    assignments: s.assignments,
    sessionOrder: s.sessionOrder,
    artifacts: s.artifacts,
    ...(s.artifactOrder === undefined || Object.keys(s.artifactOrder).length === 0 ? {} : { artifactOrder: s.artifactOrder }),
    ...(s.sessionMarks === undefined || Object.keys(s.sessionMarks).length === 0 ? {} : { sessionMarks: s.sessionMarks }),
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}

export function createGroup(s: GroupsState, label: string, newId: () => string): GroupsState {
  const clean = trimmedText(label);
  if (clean === undefined) throw emptyNameError();
  return { ...s, groups: [...s.groups, { id: newId(), name: clean, order: s.groups.length }] };
}

/**
 * Moves folders in front of another one, and renumbers every `order` from
 * scratch.
 *
 * Renumbered wholesale rather than patched: `order` is only ever read through
 * the sort in `parseGroups`, so what matters is the sequence, not the numbers.
 * Handing back a dense 0…n-1 run keeps two folders from ever sharing a value
 * through our own doing, and makes the result of a move readable in the file.
 *
 * `beforeId === undefined` means "to the end" — a folder dropped past the last
 * one. An unknown `beforeId`, or one of the moved folders itself, is treated
 * the same way rather than refused: the drop already happened as far as the
 * user is concerned, and dropping the request would be a gesture that silently
 * did nothing.
 */
export function reorderGroups(
  s: GroupsState,
  movedIds: readonly string[],
  beforeId: string | undefined,
): GroupsState {
  const moving = new Set(movedIds);
  // Taken from the state, not from `movedIds`: the caller's order is the order
  // VSCode reports a multiple selection in, which is not the one on screen.
  const moved = s.groups.filter((g) => moving.has(g.id));
  if (moved.length === 0) return s;
  const rest = s.groups.filter((g) => !moving.has(g.id));
  const at = beforeId === undefined || moving.has(beforeId) ? -1 : rest.findIndex((g) => g.id === beforeId);
  const cut = at < 0 ? rest.length : at;
  const next = [...rest.slice(0, cut), ...moved, ...rest.slice(cut)];
  return { ...s, groups: next.map((g, order) => ({ ...g, order })) };
}

/**
 * Thrown by both namings. The literal is the key of the translation bundle
 * and the text a test matches on, so it is written once.
 */
function emptyNameError(): Error {
  return new Error(vscode.l10n.t('A folder cannot have an empty name.'));
}

export function renameGroup(s: GroupsState, id: string, label: string): GroupsState {
  const clean = trimmedText(label);
  if (clean === undefined) throw emptyNameError();
  return { ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, name: clean } : g)) };
}

/**
 * `color === undefined` removes the color instead of ignoring it: « None »
 * is a choice made by the user, not an absence of choice. The property is
 * then removed from the object, so that a colorless folder does not leave
 * a dead key behind in the shared file.
 */
export function setGroupColor(s: GroupsState, id: string, color: string | undefined): GroupsState {
  return {
    ...s,
    groups: s.groups.map((g) => {
      if (g.id !== id) return g;
      const { color: _drop, ...rest } = g;
      return color === undefined ? rest : { ...rest, color };
    }),
  };
}

export function deleteGroup(s: GroupsState, id: string): GroupsState {
  const groups = s.groups.filter((g) => g.id !== id).map((g, i) => ({ ...g, order: i }));
  const assignments: Record<string, string> = {};
  for (const [sessionId, groupId] of Object.entries(s.assignments)) {
    if (groupId !== id) assignments[sessionId] = groupId;
  }
  // The folder's order disappears with it: its sessions go back to
  // « Unfiled », where they pick up the default sort again. Keeping it
  // would make a ghost ordering resurface if a folder ever reused this
  // identifier.
  const { [id]: _dropped, ...sessionOrder } = s.sessionOrder;
  // The artifacts filed there leave with it: they are still on claude.ai, and
  // in the Artifacts view — only their place here goes.
  const artifacts: Record<string, FiledArtifact> = {};
  for (const [slug, filed] of Object.entries(s.artifacts)) {
    if (filed.group !== id) artifacts[slug] = filed;
  }
  const { artifactOrder: before, ...rest } = s;
  const { [id]: _order, ...artifactOrder } = before ?? {};
  return { ...rest, groups, assignments, sessionOrder, artifacts, ...(Object.keys(artifactOrder).length === 0 ? {} : { artifactOrder }) };
}

/**
 * Files artifacts into a folder, at its end — a page already filed elsewhere
 * moves. The title is the one known now; an empty one keeps the title already
 * recorded rather than erasing it.
 */
export function fileArtifactsInGroup(
  s: GroupsState,
  items: readonly { slug: string; title: string }[],
  groupId: string,
): GroupsState {
  if (!s.groups.some((g) => g.id === groupId)) return s;
  const moving = new Set(items.map((i) => i.slug));
  const artifacts: Record<string, FiledArtifact> = {};
  for (const [slug, filed] of Object.entries(s.artifacts)) {
    if (!moving.has(slug)) artifacts[slug] = filed;
  }
  for (const { slug, title } of items) {
    if (!isSlug(slug)) continue;
    artifacts[slug] = { group: groupId, title: title.length > 0 ? title : (s.artifacts[slug]?.title ?? '') };
  }
  return { ...s, artifacts };
}

/** Takes artifacts out of their folder. Nothing happens on claude.ai. */
export function unfileArtifacts(s: GroupsState, slugs: readonly string[]): GroupsState {
  const leaving = new Set(slugs);
  if (!Object.keys(s.artifacts).some((slug) => leaving.has(slug))) return s;
  const artifacts: Record<string, FiledArtifact> = {};
  for (const [slug, filed] of Object.entries(s.artifacts)) {
    if (!leaving.has(slug)) artifacts[slug] = filed;
  }
  return { ...s, artifacts };
}

/** The artifacts a folder holds: in the order they were dragged into, then the others in the order they were filed. */
export function artifactsOfGroup(s: GroupsState, groupId: string): { slug: string; title: string }[] {
  const order = s.artifactOrder?.[groupId] ?? [];
  const at = (slug: string): number => {
    const i = order.indexOf(slug);
    return i < 0 ? order.length : i;
  };
  return Object.entries(s.artifacts)
    .filter(([, filed]) => filed.group === groupId)
    .map(([slug, filed], i) => ({ slug, title: filed.title, i }))
    .sort((a, b) => at(a.slug) - at(b.slug) || a.i - b.i)
    .map(({ slug, title }) => ({ slug, title }));
}

/**
 * The artifacts a folder shows, each under the freshest title known (`titles`,
 * by slug: the list read from claude.ai) — and under the one it was filed with
 * when that list has none for it, or an empty one. The one rule for both
 * interfaces.
 */
export function shownArtifactsOfGroup(s: GroupsState, groupId: string, titles: ReadonlyMap<string, string>): { slug: string; title: string }[] {
  return artifactsOfGroup(s, groupId).map((a) => ({ slug: a.slug, title: titles.get(a.slug) || a.title }));
}

/** Freezes the order of a folder's artifacts (21/11). An empty list removes it: « no order chosen ». */
export function setArtifactOrder(s: GroupsState, groupId: string, slugs: readonly string[]): GroupsState {
  if (!s.groups.some((g) => g.id === groupId)) return s;
  const clean = [...new Set(slugs.filter((slug) => isSlug(slug)))];
  const { artifactOrder: before, ...rest } = s;
  const { [groupId]: _dropped, ...others } = before ?? {};
  const artifactOrder = clean.length === 0 ? others : { ...others, [groupId]: clean };
  return Object.keys(artifactOrder).length === 0 ? rest : { ...rest, artifactOrder };
}

export function assign(s: GroupsState, sessionId: string, groupId: string): GroupsState {
  if (!s.groups.some((g) => g.id === groupId)) return s;
  return { ...s, assignments: { ...s.assignments, [sessionId]: groupId } };
}

export function unassign(s: GroupsState, sessionId: string): GroupsState {
  if (s.assignments[sessionId] === undefined) return s;
  const assignments = { ...s.assignments };
  delete assignments[sessionId];
  return { ...s, assignments };
}

export function groupIdOf(s: GroupsState, sessionId: string): string | undefined {
  return s.assignments[sessionId];
}

/**
 * Whether a folder holds the conversation. A filed conversation is a keep:
 * nothing but the user's own gesture takes it off the list — not its age,
 * not the end of its session, not a cap, not a transcript gone missing.
 */
export function isFiled(s: GroupsState, sessionId: string): boolean {
  return groupIdOf(s, sessionId) !== undefined;
}

export function sessionOrderOf(s: GroupsState, groupId: string | undefined): readonly string[] {
  return s.sessionOrder[orderKey(groupId)] ?? [];
}

/**
 * Freezes a folder's order. An empty list removes the entry rather than
 * writing an empty array: « no order chosen » and « an empty order » must
 * remain the same state, otherwise the file would accumulate folders
 * ordered into nothing.
 */
export function setSessionOrder(s: GroupsState, groupId: string | undefined, ids: readonly string[]): GroupsState {
  const key = orderKey(groupId);
  const { [key]: _dropped, ...rest } = s.sessionOrder;
  return { ...s, sessionOrder: ids.length === 0 ? rest : { ...rest, [key]: [...ids] } };
}

/**
 * Where sessions moved within a list land.
 *
 * `before` is the session to drop in front of — the one being hovered
 * over — and `undefined` means « to the end ». The moved ones are removed
 * first: without that, moving a session down within its own folder would
 * place it before itself and nothing would move.
 *
 * The insertion point is computed against the ORIGINAL list, then
 * corrected by the number of moved items that preceded it. Looking it up
 * in the amputated list would have a blind spot: when a session is
 * dropped onto ITSELF, it is no longer found there, and it would be sent
 * to the end — a gesture with no intent would turn into a move.
 */
export function reorder(
  current: readonly string[],
  moved: readonly string[],
  before: string | undefined,
): string[] {
  const movedSet = new Set(moved);
  const rest = current.filter((id) => !movedSet.has(id));
  if (before === undefined) return [...rest, ...moved];
  const target = current.indexOf(before);
  // Target unknown to this folder: to the end, rather than guessing.
  if (target === -1) return [...rest, ...moved];
  const removedBefore = current.slice(0, target).filter((id) => movedSet.has(id)).length;
  const at = target - removedBefore;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}
