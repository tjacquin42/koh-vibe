import { existsSync } from 'node:fs';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import * as vscode from 'vscode';
import type { SpoolDirs } from '../paths';
import type { Session } from '../events/types';
import { isEditorOrigin } from '../events/origin';
import { claims } from './claims';
import { focusPlan, focusPlanFor, type FocusPlan } from './plan';
import { parseRequest, requestFileName, requestKindOf, serializeRequest, type RequestKind, type RequestSubject, type WindowRequest } from './request';
import { openResumeTerminal, reopenPlan, resumeCommand, type EditorClosedEntry } from '../closed/reopen';
import { closePlan } from '../close/plan';
import { sessionLabel } from '../ui/labels';
import { watchFolder } from '../lib/folder-watch';
import { GUARD_TIMEOUT_MS, ReentrantGuard } from '../lib/reentrant-guard';
import { writeAtomic } from '../lib/shared-file';

// A request older than this delay is no longer honoured: it would be
// consumed out of any context (e.g. by the periodic safety net, or by an
// unrelated fs.watch event), which would jump a window to the foreground
// without the user having clicked anything.
const STALE_REQUEST_MS = 30_000;

/**
 * What the broker cannot do by itself. It knows nothing of the spool, of the
 * closed-conversation history or of the folder layout — `extension.ts` hands
 * it these two, exactly as it hands `SpoolWatcher` its `archive` callback.
 */
export interface CloseHandlers {
  /** Closes the tab here, then archives and removes the row per the outcome. */
  closeHere: (sessionId: string) => Promise<void>;
  /** Closes the tab here and greys the row where it stands, archiving nothing. */
  sleepHere: (sessionId: string) => Promise<void>;
  /** Removes the row, closing nothing and archiving nothing. */
  forget: (sessionId: string) => Promise<void>;
}

export class FocusBroker {
  private watching: { dispose(): void } | undefined;
  private readonly guard = new ReentrantGuard(GUARD_TIMEOUT_MS);
  // Two flags, not one: a warning already shown for a focus click must not
  // silence the one a reopen click deserves later, and vice versa — a user
  // who dismissed the focus warning would otherwise get nothing at all for
  // every reopen click that follows, on a section whose only gesture IS
  // reopening.
  private warnedMissingFocusCommand = false;
  private warnedMissingReopenCommand = false;
  private consumeFailureWarned = false;
  private readonly fallbacks = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly dirs: SpoolDirs,
    private readonly close: CloseHandlers,
    // Whether Claude Code's session list, in THIS window, holds an id — see
    // claude/listed.ts. Asked right before the editor command runs, here or in
    // the window a request travels to: the answer depends on the window.
    private readonly listed: (sessionId: string) => Promise<boolean>,
    /**
     * Signals the conversation whose tab we just asked Claude Code to open.
     *
     * This is the only moment where this window knows for certain which
     * session the tab about to appear belongs to: the editor's memento, the
     * only table that makes this link, is persisted state and does not yet
     * know about a tab that was just opened. Optional — the broker works
     * without it, and its tests do without it too.
     */
    private readonly onOpened?: (sessionId: string) => void,
    /**
     * Whether a conversation has a transcript yet. Claude Code writes it on
     * the first message, and lists nothing before: a fresh conversation is
     * absent from every window's list, its own included, so the list cannot
     * say which window holds it. Without the answer, every conversation is
     * taken as written.
     */
    private readonly written: (s: Session) => Promise<boolean> = async () => true,
  ) {}

  private folders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  }

  /**
   * Writes one request file for another window to consume, and arms its
   * fallback. The mechanism was inlined three times (focus, reopen, close);
   * only the request PREFIX and what to do when NOBODY consumed it differ —
   * each caller keeps that decision, documented at its call site.
   *
   * Temporary file then rename: another window woken by the same fs.watch
   * must never read a partial file.
   *
   * A second click on the same session before the first fallback expires must
   * not leave the first timer running untracked in `fallbacks`: `stop()`
   * would only see the second, and the first could fire after the extension
   * is disposed.
   *
   * Key: the request file name, never the session id alone. A focused session
   * and a reopened conversation can share the same id — the file already
   * tells them apart (`focus-` versus `reopen-`), and a `set` keyed by id
   * would overwrite the other's entry.
   */
  private async postRequest(kind: RequestKind, s: RequestSubject, onUnconsumed: () => void | Promise<void>): Promise<void> {
    const name = await this.writeRequest(kind, s);

    const existing = this.fallbacks.get(name);
    if (existing !== undefined) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.fallbacks.delete(name);
      void readFile(name, 'utf8').then(
        async () => {
          await unlink(name).catch(() => undefined);
          await onUnconsumed();
        },
        () => undefined, // consumed: nothing to do
      );
    }, 2_000);
    this.fallbacks.set(name, timer);
  }

  /** Writes one request file, without a fallback: see `postRequest`. */
  private async writeRequest(kind: RequestKind, s: RequestSubject): Promise<string> {
    const name = join(this.dirs.requests, requestFileName(kind, s.id));
    await writeAtomic(name, serializeRequest(s, Date.now()));
    return name;
  }

  /**
   * Whether this window is on the conversation's own folder — the window
   * whose Claude Code lists what was launched from it. When even this one
   * does not list the id (the user hid it), no window will: the terminal is
   * the only way back left.
   */
  private isOn(cwd: string): boolean {
    return this.folders()[0] === cwd;
  }

  /** Asks for a session's focus, wherever it lives. */
  async request(s: Session): Promise<void> {
    const claimed = claims(this.folders(), s.cwd);
    // Claiming the folder is not enough to show the conversation: a window on
    // the home folder claims every project under it, while its Claude Code
    // lists only the conversations launched from the home folder itself — the
    // reveal command would open a blank one there (15/11). A conversation no
    // list holds yet, a fresh one, cannot be placed by the lists: the window
    // that claims it keeps it, and the request says so to the others.
    const editor = isEditorOrigin(s.origin);
    const fresh = editor && !(await this.written(s));
    if (claimed && (!editor || fresh || (await this.listed(s.id)))) {
      await this.focusSession(focusPlanFor(s), 'focus');
      return;
    }
    await this.postRequest('focus', { ...s, label: sessionLabel(s), fresh }, () => {
      // If nobody consumed it and this window does not hold the project
      // either, no window does: we open it. If this one does, a window is
      // missing that could show the conversation — opening it here would only
      // start a blank one, so we say so instead.
      if (!claimed) execFile('code', ['-r', s.cwd], () => undefined);
      else
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Koh-Vibe: « {0} » is open in another window, which did not answer.', sessionLabel(s)),
        );
    });
  }

  /**
   * Asks for a closed conversation of the editor to come back in a tab.
   *
   * Only the editor path travels, and the type says so: the Claude Code
   * extension resolves the working folder of a resumed session from the
   * WINDOW's `workspaceFolders`, not from the id, so reopening from a window
   * that does not hold the project would silently resume the conversation
   * against the wrong one. A terminal reopen has no such constraint —
   * `createTerminal` takes the folder explicitly — and an origin nothing can
   * reopen has nowhere to travel to: both are settled where the click
   * happened (closed/reopen.ts `reopenClosedSession`).
   */
  async requestReopen(entry: EditorClosedEntry): Promise<void> {
    const label = sessionLabel(entry);
    if (claims(this.folders(), entry.cwd)) {
      // The editor command only when this window's list holds the id: it
      // would otherwise open a blank conversation. Through `focusSession`,
      // for the same one-time missing-command warning as the remote path.
      if (await this.listed(entry.id)) {
        await this.focusSession(focusPlan(entry.id, entry.origin, label), 'reopen');
        return;
      }
      // On the project's own folder and still not listed: hidden from Claude
      // Code's list, so no window will list it. Holding the project only
      // from a parent folder is another matter — a window on the project
      // itself lists it, and the request below finds it or opens it.
      if (this.isOn(entry.cwd)) {
        resumeInTerminal(entry.cwd, entry.id, label, 'hidden');
        return;
      }
    }
    // Nobody consumed it: no window can show the conversation. A tab is what
    // the user expects of a conversation started in the editor (15/11), not a
    // terminal — so a window opens on its project, and finds the request
    // there. Fallback deliberately different from the focus one: NO
    // `code -r`, which would replace the window the user is working in.
    await this.postRequest('reopen', { ...entry, label }, () => this.openProjectWindow(entry, label));
  }

  /**
   * Opens a new window of this editor on a closed conversation's project,
   * and leaves it a fresh reopen request to find as it starts. Only a
   * folder that is gone — a removed worktree — still goes to a terminal:
   * `claude --resume` finds the conversation by its id whatever the folder.
   */
  private async openProjectWindow(entry: EditorClosedEntry, label: string): Promise<void> {
    if (!existsSync(entry.cwd)) return resumeInTerminal(entry.cwd, entry.id, label, 'gone');
    try {
      await this.writeRequest('reopen', { ...entry, label });
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(entry.cwd), { forceNewWindow: true });
    } catch {
      resumeInTerminal(entry.cwd, entry.id, label, 'noWindow');
    }
  }

  /**
   * Asks for a conversation's tab to be closed.
   *
   * Only the window that holds the project can do it: a tab lives in one
   * window, and `claude-vscode.editor.open` — the sole way to designate a
   * session's panel — would CREATE one anywhere else.
   *
   * The caller has already ruled out every non-editor origin and asked for
   * confirmation where it was due (`requestCloseSession`, close/close.ts).
   */
  async requestClose(s: Session): Promise<void> {
    if (claims(this.folders(), s.cwd)) {
      await this.close.closeHere(s.id);
      return;
    }
    // Fallback different from both others: no `code -r` (opening a window to
    // close a tab in it makes no sense) and no message. Nobody consumed the
    // request, so no window holds the project, so no tab can exist — which is
    // exactly the "no tab found" case, and its rule is to remove the row.
    await this.postRequest('close', { ...s, label: sessionLabel(s) }, () =>
      this.close.forget(s.id).catch(() => undefined),
    );
  }

  /**
   * The moon. Same routing as `requestClose` — only the window that holds the
   * project can close a tab — and the same origin filter applied upstream.
   *
   * Where the two part company is the fallback. A close that nobody consumes
   * concludes "no window holds the project, so no tab exists" and removes the
   * row. Sleeping concludes the same thing and does the OPPOSITE: with no tab
   * to close, there is nothing to put to sleep, and the row is left exactly as
   * it was. Saying so is the point — a moon that silently did nothing would
   * read as a broken button.
   */
  async requestSleep(s: Session): Promise<void> {
    if (claims(this.folders(), s.cwd)) {
      await this.close.sleepHere(s.id);
      return;
    }
    await this.postRequest('sleep', { ...s, label: sessionLabel(s) }, () => {
      void vscode.window.showInformationMessage(
        vscode.l10n.t('Koh-Vibe: no window holds « {0} » — no tab to put to sleep.', sessionLabel(s)),
      );
    });
  }

  private async focusSession(plan: FocusPlan, gesture: 'focus' | 'reopen'): Promise<void> {
    if (plan.kind === 'explain') {
      void vscode.window.showInformationMessage(plan.message);
      return;
    }
    try {
      await vscode.commands.executeCommand(plan.command, ...plan.args);
      // `args[0]` is the id for `claude-vscode.editor.open`, the only command
      // that designates a conversation. Announced AFTER the fact: a failure
      // opens no tab, and there would be nothing to learn.
      const opened = plan.args[0];
      if (typeof opened === 'string') this.onOpened?.(opened);
    } catch {
      // One warning per extension session is enough: repeated on every
      // click, it becomes noise that gets learned to be ignored. One per
      // gesture, not a single one for both — see the comment on the two
      // fields.
      const alreadyWarned = gesture === 'focus' ? this.warnedMissingFocusCommand : this.warnedMissingReopenCommand;
      if (alreadyWarned) return;
      if (gesture === 'focus') this.warnedMissingFocusCommand = true;
      else this.warnedMissingReopenCommand = true;
      void vscode.window.showWarningMessage(
        vscode.l10n.t(
          'Koh-Vibe: the Claude Code extension does not expose a command to open a conversation in this version.',
        ),
      );
    }
  }

  start(): void {
    void this.tick();
    this.watching = watchFolder(this.dirs.requests, () => void this.tick());
  }

  stop(): void {
    this.watching?.dispose();
    this.watching = undefined;
    for (const t of this.fallbacks.values()) clearTimeout(t);
    this.fallbacks.clear();
  }

  private tick(): Promise<void> {
    return this.guard.run(
      () => this.consume(),
      () => {
        // One warning per cause is enough: same precedent as the
        // `warnedMissingFocusCommand`/`warnedMissingReopenCommand` flags
        // above.
        if (this.consumeFailureWarned) return;
        this.consumeFailureWarned = true;
        void vscode.window.showWarningMessage(
          vscode.l10n.t('Koh-Vibe: consuming the focus requests failed — it will be retried.'),
        );
      },
    );
  }

  /**
   * The close and the sleep another window asked of this one. They differ
   * only in what follows the tab closing (close/close.ts), hence one method.
   *
   * A failure here must still be surfaced: the request file is already
   * unlinked and the clicking window's own fallback has already found
   * nothing, so silence on both ends would leave the user with no idea
   * anything went wrong. Caught HERE, not by the loop's `catch` — that one
   * exists to keep one bad request from stopping the whole loop, and would
   * swallow this in total silence. Same messages as the local path
   * (extension.ts, kohVibe.closeSession and kohVibe.sleepSession).
   */
  private async closeTabHere(action: 'close' | 'sleep', sessionId: string, label: string): Promise<void> {
    const done = action === 'close' ? this.close.closeHere(sessionId) : this.close.sleepHere(sessionId);
    await done.catch(() => {
      void vscode.window.showErrorMessage(
        action === 'close'
          ? vscode.l10n.t('Koh-Vibe: could not close « {0} ».', label)
          : vscode.l10n.t('Koh-Vibe: could not put « {0} » to sleep.', label),
      );
    });
  }

  /** Only consumes the requests that concern this window's folders. */
  private async consume(): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.dirs.requests);
    } catch {
      return;
    }
    const folders = this.folders();
    const now = Date.now();
    for (const name of names) {
      // Anything else in the folder — a request still being staged — is left alone.
      const kind = requestKindOf(name);
      if (kind === undefined) continue;
      const path = join(this.dirs.requests, name);
      try {
        const request = parseRequest(kind, await readFile(path, 'utf8'));
        // Nothing any window could honour, or too old to be honoured out of
        // context: discarded without triggering anything. Left there, it
        // would be read again at every pass, by every window, for ever.
        if (request === undefined || now - request.at > STALE_REQUEST_MS) {
          await unlink(path);
          continue;
        }
        if (!claims(folders, request.cwd)) continue;
        if (request.kind === 'focus') await this.showHere(path, request);
        else if (request.kind === 'reopen') await this.reopenHere(path, request);
        else await this.closeHere(path, request, request.kind);
      } catch {
        // One request that fails — consumed by another window meanwhile —
        // must not keep the others from being read.
        continue;
      }
    }
  }

  /**
   * A close or a sleep asked by another window. Neither should ever carry a
   * non-editor origin: `closePlan` turns those into a plain forget before any
   * file is written. Honouring one would close a tab in a window where the
   * user asked for nothing. No message on success, unlike focus and reopen:
   * the effect is already visible on both sides — a tab disappears here, a
   * row disappears where the click happened.
   */
  private async closeHere(path: string, request: WindowRequest, action: 'close' | 'sleep'): Promise<void> {
    await unlink(path);
    if (closePlan(request.origin).kind === 'tab') await this.closeTabHere(action, request.sessionId, request.label);
  }

  /**
   * A focus asked by another window. This window only has what the request
   * carries, not the `Session`: the plan is rebuilt by `focusPlan`, the same
   * rule as the local path, never a copy that could drift.
   */
  private async showHere(path: string, request: WindowRequest): Promise<void> {
    const { sessionId, origin, label } = request;
    // A focus this window cannot show is left for the one that can — the
    // window that wrote it, a window on the home folder, is one of them.
    // Its fallback removes it when nobody takes it. A fresh conversation
    // is in no list yet: the claim is all there is to go by.
    if (isEditorOrigin(origin) && !request.fresh && !(await this.listed(sessionId))) return;
    await unlink(path);
    await this.announced(focusPlan(sessionId, origin, label), 'focus', label);
  }

  /** A reopen asked by another window, under `reopenPlan` — the rule of the local path. */
  private async reopenHere(path: string, request: WindowRequest): Promise<void> {
    const { sessionId, cwd, origin, label } = request;
    const plan = reopenPlan(origin, sessionId, cwd, label, await this.listed(sessionId));
    if (plan.kind === 'terminal') {
      // A reopen request never carries a terminal origin — that case is
      // handled where the click happened, without a file — and a request
      // that does is not honoured: it would open a terminal in a window
      // where the user asked for nothing. An EDITOR conversation this
      // window's list does not hold is different only on the project's
      // own folder: no window will list it, and the terminal is the only
      // way back. From a parent folder, it is left for a window on the
      // project, which the clicking window opens if none answers.
      const editor = isEditorOrigin(origin);
      if (editor && !this.isOn(cwd)) return;
      await unlink(path);
      if (editor) resumeInTerminal(cwd, sessionId, label, 'hidden');
      return;
    }
    await unlink(path);
    await this.announced(plan, 'reopen', label);
  }

  /**
   * Says what is about to open, then opens it. A single announcement, never
   * two that would contradict each other: "requested" (or "reopening") in
   * front of a command that is actually going to open something,
   * `focusSession`'s explanation otherwise.
   *
   * `void`, never `await`: this thenable only settles when the toast closes
   * (click or disappearance), sometimes seconds later. Focus is the central
   * gesture of the click (spec §6); the message is only information, it must
   * never delay it.
   */
  private async announced(plan: FocusPlan, gesture: 'focus' | 'reopen', label: string): Promise<void> {
    if (plan.kind === 'command') {
      void vscode.window.showInformationMessage(
        gesture === 'reopen' ? vscode.l10n.t('Koh-Vibe: reopening « {0} »', label) : vscode.l10n.t('Koh-Vibe: « {0} » requested', label),
      );
    }
    await this.focusSession(plan, gesture);
  }
}

/** Why an editor conversation could not come back in a tab. */
type NoTab = 'hidden' | 'gone' | 'noWindow';

/**
 * The last resort for an editor conversation: `claude --resume` in a
 * terminal, which finds it by its id whatever the folder. Never silent — a
 * conversation started in the editor is expected back in a tab (15/11), so
 * a terminal in its place says why.
 */
function resumeInTerminal(cwd: string, id: string, label: string, why: NoTab): void {
  openResumeTerminal({ cwd, name: label, command: resumeCommand(id) });
  void vscode.window.showWarningMessage(
    why === 'hidden'
      ? vscode.l10n.t('Koh-Vibe: « {0} » is hidden from Claude Code’s list here, so it cannot come back in a tab — resumed in a terminal.', label)
      : why === 'gone'
        ? vscode.l10n.t('Koh-Vibe: the folder of « {0} » no longer exists, so it cannot come back in a tab — resumed in a terminal.', label)
        : vscode.l10n.t('Koh-Vibe: no window could open on the folder of « {0} » — resumed in a terminal.', label),
  );
}
