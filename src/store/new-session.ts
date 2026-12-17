import type { Session } from '../events/types';

/**
 * The conversation that appeared since `before` was taken — the one a "new
 * session" click just opened, so that it can be filed where the click came
 * from. `isMine` keeps out what another window or a terminal may have started
 * in the meantime; among several candidates the earliest wins, since the tab
 * this window opened started first.
 */
export function newSessionAmong(
  before: ReadonlySet<string>,
  now: ReadonlyMap<string, Session>,
  isMine: (s: Session) => boolean,
): string | undefined {
  let found: Session | undefined;
  for (const s of now.values()) {
    if (before.has(s.id) || !isMine(s)) continue;
    const at = s.startedAt ?? s.lastEventAt;
    if (found === undefined || at < (found.startedAt ?? found.lastEventAt)) found = s;
  }
  return found?.id;
}

/** How long a fresh conversation gets to send its first hook after the tab opened. */
export const NEW_SESSION_WAIT_MS = 20_000;
const NEW_SESSION_POLL_MS = 300;
/** A first hook fired as the tab opened may be stamped a moment before the click was taken. */
const CLOCK_SLACK_MS = 1_000;

export interface NewSessionDeps {
  /** The sessions as they stand on disk. */
  sessions(): Promise<ReadonlyMap<string, Session>>;
  /** Opens a fresh Claude Code tab, with the start of a prompt when one is given. Fails when Claude Code has no such command. */
  open(prompt: string | undefined): Promise<void>;
  /** Whether a conversation is one this window can have started: its origin, its folder. */
  mine(s: Session): boolean;
  file(sessionId: string, groupId: string): Promise<void>;
  wait(ms: number): Promise<void>;
  now(): number;
}

/**
 * What became of the click: a tab opened and nothing more was asked
 * (`opened`), the conversation filed (`filed`), it never showed up in time
 * (`late`), or no tab could be opened at all (`no-command`).
 */
export type NewSessionOutcome = 'opened' | 'filed' | 'late' | 'no-command';

/**
 * Opens a new Claude Code tab — a fresh conversation, in this window's
 * folder — and, when the click came from a folder, files the conversation
 * there as soon as its first hook names it: left unfiled, it would be a
 * temporary one. The id is only known through the spool, hence the wait.
 */
export async function openNewSession(groupId: string | undefined, prompt: string | undefined, deps: NewSessionDeps): Promise<NewSessionOutcome> {
  const before = new Set((await deps.sessions()).keys());
  const since = deps.now();
  try {
    await deps.open(prompt);
  } catch {
    return 'no-command';
  }
  if (groupId === undefined) return 'opened';
  const isMine = (s: Session): boolean => s.lastEventAt >= since - CLOCK_SLACK_MS && deps.mine(s);
  while (deps.now() < since + NEW_SESSION_WAIT_MS) {
    const id = newSessionAmong(before, await deps.sessions(), isMine);
    if (id !== undefined) {
      await deps.file(id, groupId);
      return 'filed';
    }
    await deps.wait(NEW_SESSION_POLL_MS);
  }
  return 'late';
}
