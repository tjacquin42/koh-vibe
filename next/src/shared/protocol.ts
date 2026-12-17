/**
 * The contract between the extension host and the web view.
 *
 * Shared by both sides and imported by both bundles, so it must stay free of
 * any runtime dependency: plain types plus the two guards below. The view
 * never sees the engine's types themselves — the host maps them to these shapes,
 * which keeps the view's bundle free of `node:` and `vscode` imports and lets
 * the on-disk format evolve without touching the UI.
 */

import { isActionResult, parseAction, type Action, type ActionResult, type EditorTabs, type LanguageChoice } from './actions';
import type { ThemeState } from './theme';
import { isMenuId } from './menus';
import type { ArtifactOpen, FolderColor, MachineLook } from './actions';
import { isRecord } from './record';
import { isShortcutKey, type ShortcutKey } from './shortcuts';

type SessionStatus = 'running' | 'waiting' | 'done_unseen' | 'idle';

/** How the lists order conversations by status: the one that needs the user first, the idle one last. */
export const STATUS_RANK: Record<SessionStatus, number> = { waiting: 0, running: 1, done_unseen: 2, idle: 3 };
export type SessionOrigin = 'vscode' | 'terminal' | 'desktop' | 'sdk' | 'unknown';

export interface SessionView {
  id: string;
  /** Claude's title for the conversation, absent until it has set one. */
  title?: string;
  /**
   * Just opened, nothing written yet: idle, open, no tool run, and neither a title
   * nor a single request in its transcript. Shown as « New » (14/11). Only
   * set once the transcripts have been read — before that, a quiet old
   * conversation would pass for a new one.
   */
  fresh?: true;
  project: string;
  branch?: string;
  status: SessionStatus;
  origin: SessionOrigin;
  toolCount: number;
  lastEventAt: number;
  startedAt?: number;
  endedAt?: number;
  currentAction?: { tool: string; target?: string };
  pendingPermission?: { tool: string; summary: string };
  tokens?: { input: number; output: number };
  /**
   * When a temporary conversation — filed nowhere — leaves the list on its
   * own, if the setting is on. Absent for a filed or ended one.
   */
  expiresAt?: number;
  /** Its own colour, from the folders' palette (17/12): its title shows in it. */
  color?: FolderColor;
  /** Pinned at the top of its folder — or of no folder — (17/12). */
  pinned?: true;
}

/** A claude.ai artifact filed in a folder, beside its conversations: its page, and the title to read. */
export interface FolderArtifactView {
  slug: string;
  /** The freshest title known: claude.ai's while its list holds the page, else the one it was filed under. */
  title: string;
}

export interface FolderView {
  id: string;
  name: string;
  /** A neutral color identifier ("blue", "green"…), mapped to a value by the view. */
  color?: string;
  /** Session ids filed here, in display order. */
  sessionIds: string[];
  /** The artifacts filed here, in the order they were; absent when there is none. */
  artifacts?: FolderArtifactView[];
}

export interface UsageWindowView {
  /** 0–100. */
  percent: number;
  /** Epoch MILLISECONDS — the host converts the engine's seconds. */
  resetsAt?: number;
}

interface ModelWindowView extends UsageWindowView {
  /** The model the weekly window counts, e.g. "Opus". */
  name: string;
}

/** The windows the spending of each conversation is ranked over. */
export type SpendWindow = '5h' | '24h' | '7d';

export interface SpendEntryView {
  sessionId: string;
  /** Its title, read from its transcript; the view prefers the list's own name. */
  title?: string;
  /** Its share of what was spent in the window, 0 to 1. */
  share: number;
}

/** Which conversations spent the most (host spend.ts). */
export interface SpendView {
  windows: Record<SpendWindow, SpendEntryView[]>;
}

/** The limits as Anthropic's usage endpoint reported them at `at`. */
export interface UsageView {
  at: number;
  fiveHour?: UsageWindowView;
  weekly?: UsageWindowView;
  /** Weekly windows scoped to one model, in the order the API lists them. */
  models: ModelWindowView[];
}

export interface ArtifactView {
  slug: string;
  title: string;
  updatedAt?: number;
  pinned: boolean;
  /** The project it is filed under (or its title points to); absent for « Other ». */
  project?: string;
}

export type RoutineGroup = 'today' | 'tomorrow' | 'week' | 'later' | 'paused';

export interface RoutineView {
  id: string;
  name: string;
  enabled: boolean;
  nextRunAt?: number;
  /** Where it sits in the list, computed by the host against the snapshot's time. */
  group: RoutineGroup;
  /** Recurring schedule, a cron expression read in UTC. Absent for a one-shot. */
  cron?: string;
  /** `owner/name` of each repository it works in. */
  repos: string[];
  /**
   * A one-shot already fired or past due (`isSpent`): nothing to run, and
   * never resumed — that might run it at once, unasked.
   */
  spent: boolean;
  /** When the run under way started, if one is (15/11). */
  runningSince?: number;
}

export type ProcessKind = 'mcp' | 'shell' | 'work';

export interface ProcessView {
  pid: number;
  /** The command line made readable (the engine's `displayCommand`). */
  label: string;
  kind: ProcessKind;
  /** Seconds since it started. */
  elapsed: number;
  /** Resident memory, kilobytes. */
  rss: number;
  /** How deep under the session it sits; 0 = started by the session itself. */
  depth: number;
  /** The kind of subagent that started it (`general-purpose`…), when one did rather than the conversation itself. */
  agent?: string;
}

export interface ProcessesView {
  /** What each live conversation is running, keyed by session id. Absent = nothing. */
  bySession: Record<string, ProcessView[]>;
}

/**
 * How the machine is doing, for the meters above the processes (09/12, host
 * machine.ts). Shares are fractions, 0 to 1; memory is in bytes.
 */
export interface MachineView {
  /** How busy each core was since the reading before. */
  cores: number[];
  /** The whole machine: the cores' mean. */
  cpu: number;
  memory: { used: number; total: number };
  /** What the memory has pushed out to disk, of the room kept for it — macOS makes that room as it needs it, so both can be zero. Absent where the system does not say. */
  swap?: { used: number; total: number };
  /** The load average over a minute; absent where the system keeps none. */
  load?: number;
  /** What Claude Code's conversations take, with all they started: the processor as a share of the machine, the memory, and how many processes that is. Absent when the processes could not be listed. */
  claude?: { cpu: number; memory: number; processes: number };
}

/** Tokens as the API counts them. `cacheRead` is most of the volume; the engine's own counters leave it out. */
export interface TokenCount {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export type ActivityKind = 'prompt' | 'text' | 'tool';

export interface ActivityItemView {
  at: number;
  sessionId: string;
  kind: ActivityKind;
  /** The prompt or reply's first line, or the tool's target. */
  text: string;
  /** For a tool call: its name. */
  tool?: string;
  /** Made by a subagent of the conversation rather than the conversation itself. */
  subagent: boolean;
}

export interface ActivitySessionView {
  id: string;
  title?: string;
  project: string;
  /** The conversation's own turns, within the window. */
  tokens: TokenCount;
  /** Its subagents' turns, within the window — counted apart, shown together. */
  subagentTokens: TokenCount;
  /** Subagent transcripts active within the window. */
  subagents: number;
  /** Stretches of activity, [start, end] epoch ms, oldest first. */
  busy: [number, number][];
  /** Its latest lines, oldest first — the wall's tile. */
  tail: ActivityItemView[];
  lastAt: number;
}

/**
 * What the transcripts say about the last hours (host/activity). Built only
 * while the cockpit is open: reading transcripts is the costliest thing the
 * views ask for.
 */
export interface ActivityView {
  /** Most recently active first. */
  sessions: ActivitySessionView[];
  /** Newest first, across every conversation. */
  feed: ActivityItemView[];
}

/** One tool call on the session sheet. */
export interface SheetToolView {
  at: number;
  tool: string;
  target?: string;
  /** The subagent that made it (its id on the sheet), absent for the conversation itself. */
  agent?: string;
}

/** A subagent of the conversation, from its transcript and its `.meta.json`. */
export interface SheetAgentView {
  id: string;
  /** What it was asked: the description it was started with, or the first line of its prompt. */
  label: string;
  /** `general-purpose`, `Explore`…, when known. */
  type?: string;
  model?: string;
  tokens: TokenCount;
  tools: number;
  lastAt: number;
  /** From its meta file; absent when Claude Code did not say. */
  finished?: boolean;
}

/** A file the conversation (or one of its subagents) wrote to. */
export interface SheetFileView {
  /** Relative to the conversation's directory, or with `~` for the home — never the full home path. */
  path: string;
  /** Edit, Write… calls on it. */
  writes: number;
  lastAt: number;
}

/**
 * Everything about ONE conversation over the window: what it ran, its
 * subagents, the files it changed. Built only for the conversation the
 * cockpit shows; its processes come from `Snapshot.processes`.
 */
export interface SessionSheetView {
  id: string;
  /** Newest first, capped. */
  tools: SheetToolView[];
  toolCount: number;
  agents: SheetAgentView[];
  files: SheetFileView[];
  tokens: TokenCount;
  subagentTokens: TokenCount;
  /** The last thing the person asked, when it is in the window. */
  lastPrompt?: { at: number; text: string };
}

/** The shared settings (`settings.json`), as far as the view shows them. */
export interface SettingsView {
  animate: boolean;
  persistent: boolean;
  expireTemporary: boolean;
  /** 0–100. The sounds themselves are fixed — Attente and Fin — so the view has no name to show. */
  volume: number;
}

export interface ClosedView {
  sessionId: string;
  title?: string;
  project: string;
  closedAt: number;
  /**
   * Whether the engine can bring it back: started in the editor or in a terminal.
   * Elsewhere (SDK, unknown) the engine only explains it cannot — the row says so
   * instead of offering a click that leads nowhere.
   */
  resumable: boolean;
}

/**
 * What the views show. Nothing in it says when it was built: two builds that
 * read the same thing are the same snapshot, and are not sent twice (host
 * hub.ts).
 */
export interface Snapshot {
  sessions: SessionView[];
  folders: FolderView[];
  /** Ids of the sessions in no folder, in display order. */
  unfiled: string[];
  usage?: UsageView;
  /**
   * `folders`: the artifacts folders made by hand, which show even while they hold nothing; absent when there is none.
   * `order`: the projects in the order they were dragged into (21/11), by name; absent until one is dragged.
   */
  artifacts: { at: number; items: ArtifactView[]; folders?: string[]; order?: string[] } | undefined;
  routines: { at: number; items: RoutineView[] } | undefined;
  closed: ClosedView[];
  settings: SettingsView;
  processes?: ProcessesView;
  activity?: ActivityView;
  /** The sheet of the conversation the cockpit shows, when it shows one. */
  sheet?: SessionSheetView;
  /** The editor's tab bar (workbench.editor.showTabs), for the settings. */
  editorTabs?: EditorTabs;
  /** The tidying agent: whether Refresh asks first, and the rules it follows. */
  tidy?: { ask: boolean; rules: string[] };
  /** Koh-Vibe's colours (theme.ts), the same in every view. */
  theme?: ThemeState;
  /** Where an artifact opens (shared/actions.ts). */
  artifactOpen?: ArtifactOpen;
  /** How the machine's meters are drawn above the processes: bars when absent. */
  machineLook?: MachineLook;
  /** Whether those meters also show at the foot of the cockpit: they do when absent. */
  machineInCockpit?: boolean;
  /**
   * The editor this runs in, by name, and whether it has an integrated
   * browser — the one place the claude.ai page can open inside it: claude.ai
   * refuses to show in a frame, so a web view or the Simple Browser gets a
   * blank page.
   */
  editor?: { name: string; integratedBrowser: boolean };
  /** The conversation tab in front, if one is (host active-tab.ts). */
  activeTab?: ActiveTabView;
  /** The conversations that spent the most, by window (host spend.ts); only while the Usage tab is open. */
  spend?: SpendView;
  /**
   * Whether this window has the focus. A click that brings forward a
   * conversation living in another window ends when that window takes it
   * (view/src/reopen.ts): no tab of this one ever comes to the front.
   */
  focused?: boolean;
  /** Whether Claude Code's settings hold Koh-Vibe's hooks: without them, nothing shows up. */
  hooksInstalled?: boolean;
}

/** The tab in front: its conversation when the editor's memento says which, its title always. */
export interface ActiveTabView {
  label: string;
  sessionId?: string;
}

export const SIDEBAR_TABS = ['sessions', 'artifacts', 'routines', 'processes', 'usage'] as const;
export type SidebarTab = (typeof SIDEBAR_TABS)[number];

export function isSidebarTab(v: unknown): v is SidebarTab {
  return typeof v === 'string' && (SIDEBAR_TABS as readonly string[]).includes(v);
}

/** Which surface the view is rendering in. */
export type Surface = 'sidebar' | 'cockpit';

export interface ViewContext {
  surface: Surface;
  /** The editor's display language, e.g. "fr" or "en-us". */
  language: string;
  /** The extension's version, shown beside the name. */
  version: string;
  /**
   * New at every start of the extension: a view that sees a different one
   * from the one it remembers starts with its folders folded (14/11), where
   * a mere reload of the view keeps them as they were.
   */
  launch: string;
  /** The language picked in the settings; `language` above is what it resolves to. */
  languageChoice: LanguageChoice;
}

/** Host → view. */
/**
 * What a click on a closed conversation led to. `opening`: the engine took
 * it and the conversation is on its way — the view waits for it to show up
 * again. Anything else: nothing is coming, and the view stops waiting at
 * once — `unavailable` when the engine did not start, `gone` when the row is
 * no longer in the history, `failed` when resuming threw.
 */
export const REOPEN_OUTCOMES = ['opening', 'unavailable', 'gone', 'failed'] as const;
export type ReopenOutcome = (typeof REOPEN_OUTCOMES)[number];

export type HostMessage =
  | { type: 'init'; context: ViewContext; snapshot: Snapshot }
  | { type: 'snapshot'; snapshot: Snapshot }
  /** A build ended and found nothing new: the snapshot the view holds still stands (host hub.ts). */
  | { type: 'steady' }
  | { type: 'reopen'; sessionId: string; outcome: ReopenOutcome }
  /** The answer to the view's `act` of the same `req`. */
  | { type: 'acted'; req: number; result: ActionResult }
  /** Opens a conversation's sheet in the cockpit (the sidebar's « sheet » button, or a click the engine could not take). */
  | { type: 'showSheet'; sessionId: string }
  /** The answer to the view's `machine`: how the machine is doing now. */
  | { type: 'machine'; machine: MachineView }
  /** A keyboard shortcut the editor caught while this view had the focus (shared/shortcuts.ts). */
  | { type: 'shortcut'; key: ShortcutKey };

/** View → host. */
export type ViewMessage =
  | { type: 'ready' }
  /**
   * Whether the page has the focus (14/12): the editor never marks the
   * sidebar focused when a click lands in its page, so the page says it, and
   * the host turns it into the context key its Cmd keys wait on (host/shortcuts.ts).
   */
  | { type: 'focus'; focused: boolean }
  | { type: 'openCockpit'; sessionId?: string }
  /** The tab the view now shows: the host reads only behind it what only it shows — the processes, the spending, the cloud lists. */
  | { type: 'tab'; tab: SidebarTab }
  /** How the machine is doing, asked while the meters above the processes show (host machine.ts): answered with a `machine`. */
  | { type: 'machine' }
  /**
   * Brings a conversation to the front: the host hands the click to the
   * engine's own command, which owns the acknowledgement it writes.
   */
  | { type: 'openSession'; sessionId: string }
  /** A click on a « Recently closed » row: handed to the engine's resume, like openSession. */
  | { type: 'reopenClosed'; sessionId: string }
  /** Opens the artifact's page on claude.ai in the browser — a link, nothing written. */
  | { type: 'openArtifact'; slug: string }
  /** Which conversation's sheet the cockpit shows — `null` when none. The host builds only that one. */
  | { type: 'sheet'; sessionId: string | null }
  /** A change (actions.ts). `req` numbers it, so the answer finds its way back. */
  | { type: 'act'; req: number; action: Action }
  /**
   * A right-click item clicked (shared/menus.ts), on the row whose
   * `data-kv-menu` is `context` — checked by the host field by field. Answered
   * by an `acted` of the same `req` once it is done.
   */
  | { type: 'menu'; req: number; item: string; context: Record<string, unknown> };

/** claude.ai's slugs, as the engine accepts them (artifacts/model.ts): they end up in a URL. */
const SLUG = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * The host does not trust what the view posts: a stale view left over from an
 * older build, or a typo on the view's side, must be dropped rather than
 * reach a command with a malformed payload.
 */
export function parseViewMessage(raw: unknown): ViewMessage | undefined {
  if (!isRecord(raw)) return undefined;
  switch (raw['type']) {
    case 'ready':
      return { type: 'ready' };
    case 'focus':
      return typeof raw['focused'] === 'boolean' ? { type: 'focus', focused: raw['focused'] } : undefined;
    case 'openSession': {
      const id = raw['sessionId'];
      return typeof id === 'string' && id.length > 0 ? { type: 'openSession', sessionId: id } : undefined;
    }
    case 'reopenClosed': {
      const id = raw['sessionId'];
      return typeof id === 'string' && id.length > 0 ? { type: 'reopenClosed', sessionId: id } : undefined;
    }
    case 'openArtifact': {
      const slug = raw['slug'];
      return typeof slug === 'string' && SLUG.test(slug) ? { type: 'openArtifact', slug } : undefined;
    }
    case 'machine':
      return { type: 'machine' };
    case 'sheet': {
      const id = raw['sessionId'];
      if (id === null) return { type: 'sheet', sessionId: null };
      return typeof id === 'string' && id.length > 0 && id.length <= 128 ? { type: 'sheet', sessionId: id } : undefined;
    }
    case 'act': {
      const req = raw['req'];
      const action = parseAction(raw['action']);
      return typeof req === 'number' && Number.isSafeInteger(req) && action !== undefined ? { type: 'act', req, action } : undefined;
    }
    case 'menu': {
      const req = raw['req'];
      const context = raw['context'];
      return typeof req === 'number' && Number.isSafeInteger(req) && isMenuId(raw['item']) && isRecord(context) ? { type: 'menu', req, item: raw['item'], context } : undefined;
    }
    case 'tab':
      return isSidebarTab(raw['tab']) ? { type: 'tab', tab: raw['tab'] } : undefined;
    case 'openCockpit': {
      const id = raw['sessionId'];
      if (id === undefined) return { type: 'openCockpit' };
      return typeof id === 'string' && id.length > 0 ? { type: 'openCockpit', sessionId: id } : undefined;
    }
    default:
      return undefined;
  }
}

const isShares = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number');

/** What the meters draw without a check of their own: the cores, the curve, the memory. */
function isMachineView(v: unknown): v is MachineView {
  if (!isRecord(v)) return false;
  const amount = (x: unknown): boolean => isRecord(x) && typeof x['used'] === 'number' && typeof x['total'] === 'number';
  return isShares(v['cores']) && typeof v['cpu'] === 'number' && amount(v['memory']) && (v['swap'] === undefined || amount(v['swap']));
}

/** Same rule the other way: the view drops what it does not recognise. */
export function isHostMessage(raw: unknown): raw is HostMessage {
  if (!isRecord(raw)) return false;
  const t = raw['type'];
  if (t === 'snapshot') return isRecord(raw['snapshot']);
  if (t === 'steady') return true;
  if (t === 'init') return isRecord(raw['snapshot']) && isRecord(raw['context']);
  if (t === 'showSheet') return typeof raw['sessionId'] === 'string';
  if (t === 'machine') return isMachineView(raw['machine']);
  if (t === 'shortcut') return isShortcutKey(raw['key']);
  if (t === 'acted') return typeof raw['req'] === 'number' && isActionResult(raw['result']);
  if (t === 'reopen') return typeof raw['sessionId'] === 'string' && REOPEN_OUTCOMES.some((o) => o === raw['outcome']);
  return false;
}
