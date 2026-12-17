/**
 * What the view can ask the extension to CHANGE.
 *
 * Two kinds of change, and the split is the point:
 *
 * - The shared files (`groups.json`, `settings.json`) are written by the
 *   host itself, through the engine's store modules. Those were built for
 *   several windows writing at once — re-read right before the rename,
 *   three-way merge, replayed when another window got there first — so the
 *   view's host is one more writer among them, nothing new.
 * - What touches a conversation's state (put to sleep, close, start a new
 *   one) goes through the engine's commands: it holds what no file says —
 *   this window's tabs — and is the one writer of the spool.
 *
 * Every field is checked here, on the host side, before anything runs: the
 * ids end up in files and in the engine's commands, the names in a shared
 * file.
 */
import { parseTheme, type ThemeState } from './theme';
import { isRecord } from './record';

/** The folder palette (src/ui/colors.ts), by identifier. */
export const FOLDER_COLOR_IDS = ['blue', 'indigo', 'cyan', 'green', 'lime', 'yellow', 'orange', 'red', 'pink', 'purple'] as const;
export type FolderColor = (typeof FOLDER_COLOR_IDS)[number];

/** The boolean settings of the shared file (settings/model.ts `AppSettingsToggle`). */
export const SETTING_TOGGLES = ['animate', 'persistent', 'expireTemporary'] as const;
export type SettingToggle = (typeof SETTING_TOGGLES)[number];

/**
 * Handed to the engine's commands, which own the conversation's state. The
 * classic interface's « Remove from list » is not offered: dropped in the
 * triage (14/11) — it only hid a row that came back on the next message,
 * and the trash does better for a finished conversation. `unread`: shown
 * unread again, its dot green (19/11).
 */
const SESSION_COMMANDS = ['sleep', 'close', 'unread'] as const;
export type SessionCommand = (typeof SESSION_COMMANDS)[number];

/** The engine's TabsMode (settings/tabs.ts), in the order the classic picker offers them. */
export const EDITOR_TABS = ['multiple', 'single', 'none'] as const;
export type EditorTabs = (typeof EDITOR_TABS)[number];

export const LANGUAGE_CHOICES = ['auto', 'en', 'fr'] as const;
export type LanguageChoice = (typeof LANGUAGE_CHOICES)[number];

export const MAX_NAME = 80;
/** The most projects an order of the Artifacts tab names. */
const MAX_PROJECTS = 500;
/** claude.ai caps nothing we know of; a title longer than this is a paste gone wrong. */
export const MAX_TITLE = 200;
/** claude.ai's slugs, as the engine accepts them (artifacts/model.ts): they end up in a URL. */
const SLUG = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_IDS = 200;

/**
 * Where an artifact opens (15/11): the usual browser, or a tab of the
 * editor's integrated browser — the real claude.ai page, not a copy.
 */
export const ARTIFACT_OPENS = ['browser', 'editor'] as const;
export type ArtifactOpen = (typeof ARTIFACT_OPENS)[number];

/** How the machine's meters are drawn above the processes (09/12): htop's bars, a line per core, or four rings. */
export const MACHINE_LOOKS = ['bars', 'rings'] as const;
export type MachineLook = (typeof MACHINE_LOOKS)[number];

export type Action =
  | { kind: 'folder.create'; name: string }
  | { kind: 'folder.rename'; id: string; name: string }
  /** `null` takes the color away. */
  | { kind: 'folder.color'; id: string; color: FolderColor | null }
  /** The conversations in it stay, out of any folder — the engine's rule. */
  | { kind: 'folder.delete'; id: string }
  /**
   * A folder's rules (src/groups/rules.ts): `add` opens a conversation filed
   * there that writes the new rule, `open` shows the rules file.
   */
  | { kind: 'folder.rules'; id: string; mode: 'add' | 'open' }
  /** Moves folders in front of `before`, or to the end. */
  | { kind: 'folder.move'; ids: string[]; before?: string }
  /**
   * Files conversations in a folder — or out of any with no `folder` — and
   * sets that list's order, in one write: a drop.
   */
  | { kind: 'session.file'; ids: string[]; folder?: string; order: string[] }
  | { kind: 'session.command'; command: SessionCommand; id: string }
  /** A new conversation, filed in `folder` once it shows up (the engine does both). */
  | { kind: 'session.new'; folder?: string }
  | { kind: 'session.copyId'; id: string }
  /** A conversation's own colour, from the folders' palette (17/12); `null` takes it away. */
  | { kind: 'session.color'; id: string; color: FolderColor | null }
  /** Pins a conversation at the top of its folder — or of no folder — or unpins it (17/12). */
  | { kind: 'session.pin'; id: string; pinned: boolean }
  | { kind: 'setting.toggle'; key: SettingToggle; on: boolean }
  /**
   * 0–100; the engine stores 0–1. The volume is the only sound setting: the two
   * sounds themselves are fixed (Attente, Fin — decided in the triage).
   */
  | { kind: 'setting.volume'; percent: number }
  /** The editor's own tab bar (workbench.editor.showTabs) — not a Koh-Vibe file. */
  | { kind: 'setting.editorTabs'; mode: EditorTabs }
  /** The web views' language; `auto` follows the editor's. */
  | { kind: 'setting.language'; choice: LanguageChoice }
  /** Where artifacts open, for every view. */
  | { kind: 'setting.artifactOpen'; where: ArtifactOpen }
  | { kind: 'setting.machineLook'; look: MachineLook }
  /** The machine's meters at the foot of the cockpit, or not. */
  | { kind: 'setting.machineInCockpit'; on: boolean }
  // ── claude.ai, through the engine's own API functions
  | { kind: 'artifact.rename'; slug: string; title: string }
  | { kind: 'artifact.pin'; slug: string; pinned: boolean }
  /** For good, for everyone who could see it: the view asks first. */
  | { kind: 'artifact.delete'; slug: string }
  /** Files pages under a project of the Artifacts tab — `null` is « Other ». Local file, shared between windows. */
  | { kind: 'artifact.project'; slugs: string[]; project: string | null }
  /** A project folder renamed (15/11): `slugs` are the artifacts it shows, those there by their title included. */
  | { kind: 'artifact.renameProject'; from: string; to: string; slugs: string[] }
  /** An artifacts folder made by hand, which exists before anything is filed in it (16/11) — and its removal, which files nothing. */
  | { kind: 'artifact.newProject'; name: string }
  | { kind: 'artifact.deleteProject'; name: string }
  /** The projects of the Artifacts tab in the order they were dragged into (21/11), by name. */
  | { kind: 'artifact.orderProjects'; order: string[] }
  /** Files a page in a folder of the Sessions tab, or takes it out with no `folder`. */
  | { kind: 'artifact.folder'; slug: string; title: string; folder?: string }
  /** The artifacts of a Sessions folder in the order they were dragged into (21/11). */
  | { kind: 'artifact.folderOrder'; folder: string; slugs: string[] }
  | { kind: 'artifact.copyLink'; slug: string }
  /**
   * The tidying agent (host tidy.ts): reads the list again, then files the
   * artifacts under projects. Answered with how many moved.
   */
  | { kind: 'artifact.tidy' }
  /** Whether Tidy asks before running the agent. */
  | { kind: 'tidy.settings'; ask: boolean }
  /**
   * The agent's rules (host tidy.ts `tidyRulesFile`): `add` opens a
   * conversation that writes the new one, as a folder rule; `open` shows the file.
   */
  | { kind: 'tidy.rules'; mode: 'add' | 'open' }
  /** The colours and the four kept tunings (theme.ts), all at once. */
  | { kind: 'theme.set'; theme: ThemeState }
  /** The editor's own colours (host ide-theme.ts): Koh-Vibe's, or back to what they were. */
  | { kind: 'theme.ide'; mode: 'adapt' | 'restore' }
  /** Koh-Vibe's hooks into Claude Code's settings — the engine's installer, in a terminal. */
  | { kind: 'hooks.install' }
  /** Asks claude.ai again now, rather than at the shared five-minute pace. */
  | { kind: 'cloud.refresh'; what: 'artifacts' | 'routines' }
  /** Acts for real (messages, commits…): the view asks first. */
  | { kind: 'routine.run'; id: string }
  | { kind: 'routine.pause'; id: string; paused: boolean }
  | { kind: 'routine.copyLink'; id: string }
  | { kind: 'routine.open'; id: string }
  | { kind: 'process.copy'; pid: number; what: 'pid' | 'command' }
  /** Read again at the click, then confirmed in a dialog that lists what dies with it. */
  | { kind: 'process.kill'; pid: number };

/**
 * Why an action did not land. `engine`: it is the engine's to do, and the
 * engine did not start — the output channel says why. `cloud`: claude.ai
 * said no, or could not be reached — the output channel says which call and
 * why. `stale`: what the row showed is no longer true (a routine paused or
 * spent meanwhile, a process gone), so nothing was done. `failed`: the write
 * or the command threw. A folder gone in the meantime is not an error: the
 * merge drops the change, as it does between two windows.
 */
export const ACTION_ERRORS = ['engine', 'cloud', 'stale', 'failed'] as const;
type ActionError = (typeof ACTION_ERRORS)[number];

/** `count`: how many things an action changed, when it says (the tidying agent's moves). */
export type ActionResult = { ok: true; count?: number } | { ok: false; error: ActionError };

/** Session and folder ids: the engine writes UUIDs, but older files may hold other shapes. Never empty, never a path. */
function isId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 128 && !/[/\\\0]/.test(v);
}

function ids(v: unknown): string[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_IDS) return undefined;
  const out: string[] = [];
  for (const x of v) {
    if (!isId(x)) return undefined;
    out.push(x);
  }
  return out;
}

/** A name as typed: trimmed, non-empty, bounded. */
function cleanName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const name = v.trim();
  return name.length > 0 && name.length <= MAX_NAME ? name : undefined;
}

function isSlug(v: unknown): v is string {
  return typeof v === 'string' && SLUG.test(v);
}

function slugs(v: unknown): string[] | undefined {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_IDS) return undefined;
  return v.every(isSlug) ? v : undefined;
}

function isPid(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 1;
}

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return list.some((x) => x === v);
}

type Raw = Record<string, unknown>;

/**
 * One checker per kind of action, and the type says it: a kind added to
 * `Action` without a checker does not compile — a `switch` with a `default`
 * would have refused it at run time, and nothing would have said so.
 */
const PARSERS: { [K in Action['kind']]: (raw: Raw) => Extract<Action, { kind: K }> | undefined } = {
  'folder.create': (raw) => {
    const name = cleanName(raw['name']);
    return name === undefined ? undefined : { kind: 'folder.create', name };
  },
  'folder.rename': (raw) => {
    const name = cleanName(raw['name']);
    return name === undefined || !isId(raw['id']) ? undefined : { kind: 'folder.rename', id: raw['id'], name };
  },
  'folder.color': (raw) => {
    const color = raw['color'];
    if (!isId(raw['id'])) return undefined;
    if (color === null) return { kind: 'folder.color', id: raw['id'], color: null };
    return oneOf(FOLDER_COLOR_IDS, color) ? { kind: 'folder.color', id: raw['id'], color } : undefined;
  },
  'folder.delete': (raw) => (isId(raw['id']) ? { kind: 'folder.delete', id: raw['id'] } : undefined),
  'folder.rules': (raw) => {
    const mode = raw['mode'];
    return isId(raw['id']) && (mode === 'add' || mode === 'open') ? { kind: 'folder.rules', id: raw['id'], mode } : undefined;
  },
  'folder.move': (raw) => {
    const moved = ids(raw['ids']);
    const before = raw['before'];
    if (moved === undefined || moved.length === 0) return undefined;
    if (before === undefined) return { kind: 'folder.move', ids: moved };
    return isId(before) ? { kind: 'folder.move', ids: moved, before } : undefined;
  },
  'session.file': (raw) => {
    const moved = ids(raw['ids']);
    const order = ids(raw['order']);
    const folder = raw['folder'];
    if (moved === undefined || moved.length === 0 || order === undefined) return undefined;
    if (folder === undefined) return { kind: 'session.file', ids: moved, order };
    return isId(folder) ? { kind: 'session.file', ids: moved, folder, order } : undefined;
  },
  'session.command': (raw) => (oneOf(SESSION_COMMANDS, raw['command']) && isId(raw['id']) ? { kind: 'session.command', command: raw['command'], id: raw['id'] } : undefined),
  'session.new': (raw) => {
    const folder = raw['folder'];
    if (folder === undefined) return { kind: 'session.new' };
    return isId(folder) ? { kind: 'session.new', folder } : undefined;
  },
  'session.copyId': (raw) => (isId(raw['id']) ? { kind: 'session.copyId', id: raw['id'] } : undefined),
  'session.color': (raw) => {
    const color = raw['color'];
    if (!isId(raw['id'])) return undefined;
    if (color === null) return { kind: 'session.color', id: raw['id'], color: null };
    return oneOf(FOLDER_COLOR_IDS, color) ? { kind: 'session.color', id: raw['id'], color } : undefined;
  },
  'session.pin': (raw) => (isId(raw['id']) && typeof raw['pinned'] === 'boolean' ? { kind: 'session.pin', id: raw['id'], pinned: raw['pinned'] } : undefined),
  'setting.toggle': (raw) => (oneOf(SETTING_TOGGLES, raw['key']) && typeof raw['on'] === 'boolean' ? { kind: 'setting.toggle', key: raw['key'], on: raw['on'] } : undefined),
  'setting.volume': (raw) => {
    const p = raw['percent'];
    return typeof p === 'number' && Number.isInteger(p) && p >= 0 && p <= 100 ? { kind: 'setting.volume', percent: p } : undefined;
  },
  'setting.editorTabs': (raw) => (oneOf(EDITOR_TABS, raw['mode']) ? { kind: 'setting.editorTabs', mode: raw['mode'] } : undefined),
  'setting.language': (raw) => (oneOf(LANGUAGE_CHOICES, raw['choice']) ? { kind: 'setting.language', choice: raw['choice'] } : undefined),
  'setting.artifactOpen': (raw) => (oneOf(ARTIFACT_OPENS, raw['where']) ? { kind: 'setting.artifactOpen', where: raw['where'] } : undefined),
  'setting.machineInCockpit': (raw) => (typeof raw['on'] === 'boolean' ? { kind: 'setting.machineInCockpit', on: raw['on'] } : undefined),
  'setting.machineLook': (raw) => (oneOf(MACHINE_LOOKS, raw['look']) ? { kind: 'setting.machineLook', look: raw['look'] } : undefined),
  'artifact.rename': (raw) => {
    const title = typeof raw['title'] === 'string' ? raw['title'].trim() : '';
    return isSlug(raw['slug']) && title.length > 0 && title.length <= MAX_TITLE ? { kind: 'artifact.rename', slug: raw['slug'], title } : undefined;
  },
  'artifact.pin': (raw) => (isSlug(raw['slug']) && typeof raw['pinned'] === 'boolean' ? { kind: 'artifact.pin', slug: raw['slug'], pinned: raw['pinned'] } : undefined),
  'artifact.delete': (raw) => (isSlug(raw['slug']) ? { kind: 'artifact.delete', slug: raw['slug'] } : undefined),
  'artifact.newProject': (raw) => {
    const name = cleanName(raw['name']);
    return name === undefined ? undefined : { kind: 'artifact.newProject', name };
  },
  'artifact.deleteProject': (raw) => {
    const name = cleanName(raw['name']);
    return name === undefined ? undefined : { kind: 'artifact.deleteProject', name };
  },
  'artifact.renameProject': (raw) => {
    // None at all for a folder made by hand that holds nothing yet.
    const list = Array.isArray(raw['slugs']) && raw['slugs'].length === 0 ? [] : slugs(raw['slugs']);
    const from = cleanName(raw['from']);
    const to = cleanName(raw['to']);
    return list === undefined || from === undefined || to === undefined ? undefined : { kind: 'artifact.renameProject', from, to, slugs: list };
  },
  'artifact.orderProjects': (raw) => {
    const order = raw['order'];
    if (!Array.isArray(order) || order.length > MAX_PROJECTS) return undefined;
    const names = order.map(cleanName);
    return names.every((n): n is string => n !== undefined) ? { kind: 'artifact.orderProjects', order: names } : undefined;
  },
  'artifact.project': (raw) => {
    const list = slugs(raw['slugs']);
    if (list === undefined) return undefined;
    if (raw['project'] === null) return { kind: 'artifact.project', slugs: list, project: null };
    const project = cleanName(raw['project']);
    return project === undefined ? undefined : { kind: 'artifact.project', slugs: list, project };
  },
  'artifact.folder': (raw) => {
    const title = raw['title'];
    const folder = raw['folder'];
    if (!isSlug(raw['slug']) || typeof title !== 'string' || title.length > MAX_TITLE) return undefined;
    if (folder === undefined) return { kind: 'artifact.folder', slug: raw['slug'], title };
    return isId(folder) ? { kind: 'artifact.folder', slug: raw['slug'], title, folder } : undefined;
  },
  'artifact.folderOrder': (raw) => {
    const list = slugs(raw['slugs']);
    return list === undefined || !isId(raw['folder']) ? undefined : { kind: 'artifact.folderOrder', folder: raw['folder'], slugs: list };
  },
  'artifact.copyLink': (raw) => (isSlug(raw['slug']) ? { kind: 'artifact.copyLink', slug: raw['slug'] } : undefined),
  'artifact.tidy': () => ({ kind: 'artifact.tidy' }),
  'tidy.settings': (raw) => (typeof raw['ask'] === 'boolean' ? { kind: 'tidy.settings', ask: raw['ask'] } : undefined),
  'tidy.rules': (raw) => {
    const mode = raw['mode'];
    return mode === 'add' || mode === 'open' ? { kind: 'tidy.rules', mode } : undefined;
  },
  'theme.set': (raw) => {
    const theme = parseTheme(raw['theme']);
    return theme === undefined ? undefined : { kind: 'theme.set', theme };
  },
  'theme.ide': (raw) => {
    const mode = raw['mode'];
    return mode === 'adapt' || mode === 'restore' ? { kind: 'theme.ide', mode } : undefined;
  },
  'hooks.install': () => ({ kind: 'hooks.install' }),
  'cloud.refresh': (raw) => {
    const what = raw['what'];
    return what === 'artifacts' || what === 'routines' ? { kind: 'cloud.refresh', what } : undefined;
  },
  'routine.run': (raw) => (isSlug(raw['id']) ? { kind: 'routine.run', id: raw['id'] } : undefined),
  'routine.pause': (raw) => (isSlug(raw['id']) && typeof raw['paused'] === 'boolean' ? { kind: 'routine.pause', id: raw['id'], paused: raw['paused'] } : undefined),
  'routine.copyLink': (raw) => (isSlug(raw['id']) ? { kind: 'routine.copyLink', id: raw['id'] } : undefined),
  'routine.open': (raw) => (isSlug(raw['id']) ? { kind: 'routine.open', id: raw['id'] } : undefined),
  'process.copy': (raw) => {
    const what = raw['what'];
    return isPid(raw['pid']) && (what === 'pid' || what === 'command') ? { kind: 'process.copy', pid: raw['pid'], what } : undefined;
  },
  'process.kill': (raw) => (isPid(raw['pid']) ? { kind: 'process.kill', pid: raw['pid'] } : undefined),
};

function isKind(v: unknown): v is Action['kind'] {
  // Own keys only: `constructor` and `__proto__` are on every object.
  return typeof v === 'string' && Object.hasOwn(PARSERS, v);
}

export function parseAction(raw: unknown): Action | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = raw['kind'];
  return isKind(kind) ? PARSERS[kind](raw) : undefined;
}

export function isActionResult(v: unknown): v is ActionResult {
  if (!isRecord(v)) return false;
  if (v['ok'] === true) return true;
  return v['ok'] === false && oneOf(ACTION_ERRORS, v['error']);
}
