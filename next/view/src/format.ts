import type { SessionView, Snapshot } from '../../src/shared/protocol';
import type { Translate } from './i18n';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Coarse on purpose: a side panel reads at a glance, not to the second. */
export function formatAge(ms: number, t: Translate): string {
  if (ms < MIN) return t('age.now');
  if (ms < HOUR) return t('age.min', { n: Math.floor(ms / MIN) });
  if (ms < DAY) return t('age.hour', { n: Math.floor(ms / HOUR) });
  return t('age.day', { n: Math.floor(ms / DAY) });
}

/**
 * Rounded, as decided during the triage: "12k", "1.4M" — the exact figure
 * says nothing more at a glance and takes three times the room.
 */
export function formatTokens(n: number): string {
  if (n < 1_000) return String(Math.round(n));
  if (n < 1_000_000) return `${Math.round(n / 1_000)}k`;
  const m = n / 1_000_000;
  return `${m < 10 ? m.toFixed(1).replace(/\.0$/, '') : Math.round(m)}M`;
}

export function sessionTitle(s: SessionView, t: Translate): string {
  const title = s.title?.trim();
  if (title !== undefined && title.length > 0) return title;
  // Nothing written yet (SessionView.fresh): plain « New » where only text fits; atoms/SessionName.tsx dresses it.
  if (s.fresh === true) return 'New';
  return s.branch !== undefined ? `${s.project} · ${s.branch}` : s.project || t('session.untitled');
}

/** Tools whose name the views never show: a question asked to you says nothing as « AskUserQuestion » (15/11). */
const QUIET_TOOLS: ReadonlySet<string> = new Set(['AskUserQuestion']);

/** Whether a tool's name is left out of the views. */
export function isQuietTool(name: string): boolean {
  return QUIET_TOOLS.has(name);
}

/** A tool and what it acts on, as one line: « Edit src/a.ts ». */
export function actionLabel(action: { tool: string; target?: string }): string {
  return action.target !== undefined ? `${toolLabel(action.tool)} ${action.target}` : toolLabel(action.tool);
}

/** The second line: what it is doing now, else where it lives. */
export function sessionDetail(s: SessionView): string {
  // A quiet tool's wait or action says nothing: the conversation's place instead.
  if (s.pendingPermission !== undefined && !isQuietTool(s.pendingPermission.tool)) return `${toolLabel(s.pendingPermission.tool)} · ${s.pendingPermission.summary}`;
  if (s.status === 'running' && s.currentAction !== undefined && !isQuietTool(s.currentAction.tool)) return actionLabel(s.currentAction);
  return s.branch !== undefined ? `${s.project} · ${s.branch}` : s.project;
}

const FORMATS = {
  time: { hour: '2-digit', minute: '2-digit' },
  weekday: { weekday: 'short' },
  date: { day: 'numeric', month: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Building a formatter is far dearer than using one, and every row of a list asks for the same: one per language and kind. */
function formatter(language: string, kind: keyof typeof FORMATS): Intl.DateTimeFormat {
  const key = `${language}|${kind}`;
  let f = formatters.get(key);
  if (f === undefined) {
    f = new Intl.DateTimeFormat(language, FORMATS[kind]);
    formatters.set(key, f);
  }
  return f;
}

/**
 * An exact moment, as a reset deadline or a routine's next run reads best:
 * "14:30" today, "Thu 14:30" within the week, "14 Nov 14:30" beyond.
 */
export function formatWhen(at: number, now: number, language: string): string {
  const time = formatter(language, 'time').format(at);
  const startOfDay = (ms: number): number => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((startOfDay(at) - startOfDay(now)) / DAY);
  if (days === 0) return time;
  if (days > 0 && days < 7) return `${formatter(language, 'weekday').format(at)} ${time}`;
  return `${formatter(language, 'date').format(at)} ${time}`;
}

/** Resident memory in whole megabytes; under one, one. */
export function megabytes(kb: number): number {
  return Math.max(1, Math.round(kb / 1024));
}

/** Bytes as gigabytes, with one decimal as the language writes it — none when the figure is round. */
export function formatGb(bytes: number, language: string): string {
  const gb = Math.round((bytes / 2 ** 30) * 10) / 10;
  return gb.toLocaleString(language, { minimumFractionDigits: Number.isInteger(gb) ? 0 : 1, maximumFractionDigits: 1 });
}

/** Folded for search: case and accents ignored, so « depense » finds « Dépense ». */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The unfiled list's key, wherever a folder id is expected — never a folder id itself (folder ids are UUIDs). */
export const UNFILED = 'unfiled';

/** Every listed conversation's folder id; `UNFILED` for the temporary ones. */
export function folderIndex(snap: Snapshot): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of snap.folders) for (const id of f.sessionIds) out.set(id, f.id);
  for (const id of snap.unfiled) out.set(id, UNFILED);
  return out;
}

/** Whether a folder holds the conversation — only those can be put to sleep (15/11). */
export function isFiled(where: ReadonlyMap<string, string>, sessionId: string): boolean {
  const folder = where.get(sessionId);
  return folder !== undefined && folder !== UNFILED;
}

export type Tone = 'wait' | 'run' | 'done' | 'idle' | 'ended';

export function toneOf(s: SessionView): Tone {
  if (s.endedAt !== undefined) return 'ended';
  switch (s.status) {
    case 'waiting':
      return 'wait';
    case 'running':
      return 'run';
    case 'done_unseen':
      return 'done';
    case 'idle':
      return 'idle';
  }
}

export interface Counts {
  waiting: number;
  running: number;
  done: number;
}

/** The open conversations by state — the closed ones count for nothing. */
export function countsOf(sessions: Iterable<SessionView>): Counts {
  const c: Counts = { waiting: 0, running: 0, done: 0 };
  for (const s of sessions) {
    if (s.endedAt !== undefined) continue;
    if (s.status === 'waiting') c.waiting++;
    else if (s.status === 'running') c.running++;
    else if (s.status === 'done_unseen') c.done++;
  }
  return c;
}

/**
 * A tool's name as a line can hold it: an MCP tool (`mcp__server__tool`)
 * reads « server › tool » — the prefix says nothing, and the whole name is
 * long enough to push the line out of its box (14/11).
 */
export function toolLabel(name: string): string {
  // A question asked to you is no tool to name (15/11): nowhere in the views.
  if (QUIET_TOOLS.has(name)) return '';
  const m = /^mcp__([^_]+(?:_[^_]+)*?)__(.+)$/.exec(name);
  return m === null ? name : `${m[1]} › ${m[2]}`;
}
