import type { ClosedEntry } from '../../../src/closed/model';
import type { ReopenOutcome } from '../shared/protocol';

/** The engine's row click by id (src/extension.ts): acknowledge, then bring the tab forward. */
export const FOCUS_COMMAND = 'kohVibe.focusSessionById';

export interface OpenSessionDeps {
  /** Whether the engine started: its commands exist only then (engine.ts). */
  engineRuns(): Promise<boolean>;
  run(command: string, sessionId: string): Thenable<unknown>;
  /** When the engine cannot take it: the cockpit, on that conversation. */
  fallback(sessionId: string): void;
}

/**
 * A click on a conversation.
 *
 * Opening a conversation is not a read: it is acknowledged (an event in the
 * spool) and the window holding its tab is asked to bring it forward. The
 * engine does both, in its own command — the very thing a click in the
 * classic list does — and knows what only a window's memory holds: a tab
 * restored at reload, which no file says (14/11).
 *
 * Without the engine, or when its command fails, the click falls back to the
 * cockpit, on that conversation.
 */
export async function openSession(sessionId: string, deps: OpenSessionDeps): Promise<'engine' | 'fallback'> {
  try {
    if (await deps.engineRuns()) {
      await deps.run(FOCUS_COMMAND, sessionId);
      return 'engine';
    }
  } catch {
    // On to the cockpit.
  }
  deps.fallback(sessionId);
  return 'fallback';
}

/** The engine's click on a « Recently closed » row (src/extension.ts). */
export const REOPEN_COMMAND = 'kohVibe.reopenSession';

export interface ReopenDeps {
  /** The entry as closed.json holds it — the command takes its own type. */
  read(sessionId: string): Promise<ClosedEntry | undefined>;
  engineRuns(): Promise<boolean>;
  run(command: string, arg: ClosedEntry): Thenable<unknown>;
}

/**
 * A click on a closed conversation.
 *
 * Resuming writes: the row leaves closed.json once the conversation is back,
 * and another window may be asked to open it. The engine's command does it,
 * and decides HOW it comes back (editor tab, terminal running `claude
 * --resume`, or a message saying it cannot): nothing of that is guessed here.
 *
 * There is no fallback this time: without the engine nothing can resume, and
 * the view says so.
 */
export async function reopenClosed(sessionId: string, deps: ReopenDeps): Promise<ReopenOutcome> {
  const [entry, engine] = await Promise.all([deps.read(sessionId), deps.engineRuns()]);
  if (!engine) return 'unavailable';
  if (entry === undefined) return 'gone';
  try {
    await deps.run(REOPEN_COMMAND, entry);
    return 'opening';
  } catch {
    return 'failed';
  }
}
