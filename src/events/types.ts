/**
 * The two closed vocabularies of a session, each as the list its type is
 * derived from: a member added to one is a member of the other, and the
 * guards below — what every file read back from disk goes through — cannot
 * drift from the types. Membership is asked of the list, never of an object's
 * keys: `'toString' in {}` is true.
 */
const STATUSES = ['running', 'waiting', 'done_unseen', 'idle'] as const;
export type Status = (typeof STATUSES)[number];
const ORIGINS = ['vscode', 'terminal', 'desktop', 'sdk', 'unknown'] as const;
export type Origin = (typeof ORIGINS)[number];

export function isStatus(v: unknown): v is Status {
  return (STATUSES as readonly unknown[]).includes(v);
}

export function isOrigin(v: unknown): v is Origin {
  return (ORIGINS as readonly unknown[]).includes(v);
}

export const HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  // A tool that failed or was stopped (21/11): `is_interrupt` when the user
  // stopped it — the × on a question, Escape. Without it, a question closed
  // that way kept its conversation « waiting » for good.
  'PostToolUseFailure',
  'PermissionRequest',
  'Notification',
  'Stop',
  'SessionEnd',
] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

/**
 * Events produced by the extension itself, dropped into the same spool:
 * `Ack`, a conversation seen; `Unread`, one shown unread again on demand
 * (19/11); `Gone`, one whose process is gone and never said so — the
 * `SessionEnd` a killed process could not send (claude/lost.ts).
 */
export const LOCAL_EVENTS = ['Ack', 'Unread', 'Gone'] as const;
export type LocalEvent = (typeof LOCAL_EVENTS)[number];

export type EventName = HookEvent | LocalEvent;

/** Normalized event: the reducer never sees a raw payload. */
export interface SpoolEvent {
  event: EventName;
  at: number;
  entrypoint: string;
  termProgram: string;
  sessionId: string;
  cwd: string;
  transcriptPath?: string;
  toolName?: string;
  toolTarget?: string;
  message?: string;
  /**
   * On Notification: what it is about, as Claude Code names it —
   * `permission_prompt`, `elicitation_dialog`, `idle_prompt`, `auth_success`.
   * Absent on a version that names nothing.
   */
  notification?: string;
  /** On PostToolUseFailure: the user stopped the tool (`is_interrupt`), rather than it failing on its own. */
  interrupted?: true;
  /**
   * The subagent that made this tool call, when one did.
   *
   * Claude Code puts `agent_id` and `agent_type` on the calls a subagent
   * makes, under the PARENT conversation's session id; a call the
   * conversation makes itself carries neither. Absent here therefore means
   * "the conversation did this", not "unknown".
   */
  agentId?: string;
  agentType?: string;
  /**
   * The artifact a call of the Artifact tool published or updated — its slug,
   * as the artifacts listing names it. Read on PostToolUse only, off the
   * tool's result: what files a new artifact under its session's project
   * (artifacts/publish.ts).
   */
  artifactId?: string;
}

/**
 * A command a subagent is running for a conversation — what the process view
 * marks (process/agents.ts). `target` is the command as the spool keeps it:
 * the only thing that ties a hook event to a process.
 */
export interface AgentCall {
  target: string;
  id: string;
  /** The kind of agent Claude Code resolved, e.g. `general-purpose`. */
  type: string;
  at: number;
}

export interface Session {
  id: string;
  cwd: string;
  project: string;
  branch?: string;
  /** The conversation's title, read from the transcript. Absent until Claude has set one. */
  title?: string;
  origin: Origin;
  status: Status;
  currentAction?: { tool: string; target?: string };
  pendingPermission?: { tool: string; summary: string };
  /** Set on PreToolUse, cleared on PostToolUse. Suspends expiry. */
  inFlightSince?: number;
  toolCount: number;
  /**
   * The commands its subagents are running right now. Kept with the state
   * rather than in the window that drained the event: one window drains
   * (spool/lock.ts), and every window shows the processes.
   */
  agentCalls?: AgentCall[];
  tokens?: { input: number; output: number };
  startedAt?: number;
  lastEventAt: number;
  /**
   * When a hook of the conversation last set `status` (14/12). Not
   * `lastEventAt`: a click (`Ack`), a « mark as unread » or Claude Code's
   * idle reminder move that one and say nothing of the status — and an
   * interruption read from the transcript must still outdate it
   * (transcript/tokens.ts `settleInterrupted`). Absent from a state file
   * written before it.
   */
  statusAt?: number;
  transcriptPath?: string;
  /**
   * When the conversation ended — its tab closed, its process gone
   * (`SessionEnd`). An ended conversation stays on the list, greyed and in its
   * folder, until the user removes it or the cap on ended ones drops it; a
   * click brings it back, and any hook clears the mark.
   */
  endedAt?: number;
  /**
   * Taken off the list by the user ("Remove from the list") while its process
   * still runs. Kept on disk so that a rescan does not bring it straight back;
   * cleared by the next hook, which is the activity the user removed it for
   * lack of.
   */
  hidden?: true;
  /**
   * A tab the editor restored and nobody has opened since: no process, no
   * registry entry, no hook — known only from the editor's own persisted
   * state. Never written to the spool; lives in the memory of the window that
   * holds the tab. A click wakes it, and a real session takes its place.
   */
  dormant?: true;
  /**
   * What an ended conversation had not been seen as yet: waiting for the
   * user, or finished unread (19/11). An editor that quits ends every
   * conversation, and its end makes it idle; this is what its tab, restored
   * with the editor, shows again (claude/dormant.ts `shownSession`). Gone
   * once it is seen (`Ack`), or once it speaks again.
   */
  endedStatus?: 'waiting' | 'done_unseen';
  /**
   * Shown unread by hand (« Mark as unread », 19/11): nothing happened in the
   * conversation, so its green dot rings no sound (sound/model.ts). Gone once
   * it is seen, or once it speaks again — a real finish rings.
   */
  markedUnread?: true;
}
