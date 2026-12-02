import * as vscode from 'vscode';
import type { ClosedEntry } from './model';
import { sessionLabel } from '../ui/labels';
import { isEditorOrigin, type EditorOrigin } from '../events/origin';

/** A closed conversation of the editor: the only kind that comes back in a tab, and travels between windows for it. */
export type EditorClosedEntry = ClosedEntry & { origin: EditorOrigin };

function isEditorEntry(entry: ClosedEntry): entry is EditorClosedEntry {
  return isEditorOrigin(entry.origin);
}

/**
 * What a terminal runs to resume a conversation: found by its id, whatever
 * the folder. The id reaches a command line here and nowhere else — safe
 * because every id is checked where it is read: at the spool boundary, when
 * `closed.json` is read back, and in a request from another window
 * (`isValidSessionId`).
 */
export function resumeCommand(sessionId: string): string {
  return `claude --resume ${sessionId}`;
}

export type ReopenPlan =
  | { kind: 'command'; command: string; args: readonly string[] }
  | { kind: 'terminal'; cwd: string; name: string; command: string }
  | { kind: 'explain'; message: string };

/**
 * The only rule that decides how a closed conversation comes back. Twin of
 * `focusPlan`, and it follows the same discipline: an absent or invalid origin
 * NEVER falls back to a guessed command — reopening something the user did not
 * ask for is worse than explaining that we cannot.
 *
 * `origin` is not typed `Origin`: the remote path — the window consuming a
 * request written by another one — has only what an untrusted JSON file
 * carried, not a `ClosedEntry`.
 */
export function reopenPlan(origin: unknown, sessionId: string, cwd: string, label: string, listed: boolean): ReopenPlan {
  const terminal: ReopenPlan = { kind: 'terminal', cwd, name: label, command: resumeCommand(sessionId) };
  if (isEditorOrigin(origin)) {
    // `listed`: whether Claude Code's session list, in the window that runs
    // the command, holds this id (claude/listed.ts). When it does not, the
    // command starts a BLANK conversation — observed — and a terminal is the
    // only way back: `claude --resume` finds a conversation by its id across
    // every project.
    return listed ? { kind: 'command', command: 'claude-vscode.editor.open', args: [sessionId] } : terminal;
  }
  if (origin === 'terminal') return terminal;
  const suffix = typeof origin === 'string' && origin.length > 0 ? ` (${origin})` : '';
  return {
    kind: 'explain',
    message: vscode.l10n.t('Koh-Vibe: « {0} » ran outside the editor and the terminal{1} — nothing to reopen here.', label, suffix),
  };
}

/**
 * A fresh terminal on the conversation's folder, resuming it. Fresh: the old
 * one is gone, and koh-vibe does not know which one it was.
 */
export function openResumeTerminal(plan: { cwd: string; name: string; command: string }): void {
  const terminal = vscode.window.createTerminal({ cwd: plan.cwd, name: plan.name });
  terminal.sendText(plan.command);
  terminal.show();
}

/**
 * What a reopen did: whether anything is now on its way. `explain` and
 * `failed` mean nothing is — the caller shows no wait for them.
 */
export type ReopenOutcome = 'terminal' | 'editor' | 'explain' | 'failed';

/**
 * Executes what a click on a closed conversation's row asks for. Extracted
 * of the click on an ended row (`kohVibe.focusSession`, extension.ts) for
 * the same reason `acknowledgeVisibleSessions`/`acknowledgeClickedSession`
 * were pulled out of extension.ts's onVisible/focusSession — see
 * `focus/acknowledge.ts`'s header comment: a composition point living
 * directly in extension.ts has no automated coverage, and a reviewer has
 * already proven by mutation, on this exact codebase, that a broken call
 * site can compile and stay green while only the pure primitive underneath
 * (here, `reopenPlan`) is tested.
 *
 * `requestReopen` is injected rather than importing `FocusBroker` directly —
 * the same shape as `checkHooksInstalled`/`onDrop` on `SessionsTree`, or the
 * `archive` callback on `SpoolWatcher`: this function does not need to know
 * HOW an editor conversation reaches the window that can show it, only that
 * something does, so a test can drive it without constructing a broker.
 *
 * Only an editor conversation is handed over. Everything else is settled
 * HERE, where the click happened: a terminal opens locally, and an origin
 * nothing can reopen is explained.
 */
export async function reopenClosedSession(
  entry: ClosedEntry,
  requestReopen: (e: EditorClosedEntry) => Promise<void>,
): Promise<ReopenOutcome> {
  if (isEditorEntry(entry)) {
    // The tab can only come back in a window that holds the project: the
    // broker takes care of that, locally or by request. The catch stays — an
    // unhandled rejection would be worse — but a silently swallowed failure
    // here (full disk, `requests/` removed at runtime) would leave the click
    // doing and saying nothing, on a section whose only gesture IS this one.
    return requestReopen(entry).then(
      () => 'editor' as const,
      () => {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: could not reopen « {0} ».', sessionLabel(entry)));
        return 'failed' as const;
      },
    );
  }
  // `listed` is the question of the window that runs an editor command: it
  // changes nothing for the origins left here.
  const plan = reopenPlan(entry.origin, entry.id, entry.cwd, sessionLabel(entry), true);
  if (plan.kind === 'terminal') {
    openResumeTerminal(plan);
    return 'terminal';
  }
  if (plan.kind === 'explain') void vscode.window.showInformationMessage(plan.message);
  return 'explain';
}
