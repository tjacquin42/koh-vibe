import * as vscode from 'vscode';
import { shownSession, tabSession } from '../claude/dormant';
import { needsConfirmation, requestCloseSession } from '../close/close';
import type { ClosedEntry } from '../closed/model';
import { ENGINE_COMMANDS } from '../commands';
import type { Session } from '../events/types';
import { clickSession, type ClickDeps } from '../focus/click';
import { closedIdOfNode } from './closed-tree';
import { sessionLabel } from './labels';
import { sessionIdOfNode } from './tree';

export interface SessionCommandDeps {
  /** The conversation as the last render showed it — with the title only its transcript gives. */
  shown(id: string): Session | undefined;
  /** This window's restored tab for it, as last taken stock of (claude/window-tabs.ts). */
  restored(id: string): Session | undefined;
  /** Its state file. */
  read(id: string): Promise<Session | undefined>;
  click: ClickDeps;
  /** Its dot green again, as if it had just finished — through the spool, so that every window agrees. */
  markUnread(s: Session): Promise<void>;
  /** The moon and the trash, sent to the window that holds the conversation (focus/broker.ts). */
  requestSleep(s: Session): Promise<void>;
  requestClose(s: Session): Promise<void>;
  archive(s: Session): Promise<void>;
  /** Takes the row off the list, closing nothing (close/rows.ts). */
  forget(id: string): Promise<void>;
}

/**
 * The gestures on a conversation. The new views run some of them too
 * (commands.ts), by id or with a row of the tree's shape.
 */
export function registerSessionCommands(deps: SessionCommandDeps): vscode.Disposable[] {
  const focus = async (s: Session): Promise<void> => {
    const outcome = await clickSession(s, deps.click);
    if (outcome === 'unlocated') {
      void vscode.window.showInformationMessage(
        vscode.l10n.t('Koh-Vibe: « {0} » is a restored tab this window cannot tell apart — click it in the tab bar.', sessionLabel(s)),
      );
    } else if (outcome === 'empty') {
      void vscode.window.showInformationMessage(vscode.l10n.t('Koh-Vibe: « {0} » never got a message — nothing to resume.', sessionLabel(s)));
    }
  };
  /**
   * The conversation as its row shows it. A tab restored at reload is dormant
   * in this window's memory only: read from disk alone it looked closed, and
   * resuming it opened a blank one.
   */
  const rowOf = async (id: string): Promise<Session | undefined> => deps.shown(id) ?? shownSession(await deps.read(id), deps.restored(id));
  return [
    vscode.commands.registerCommand('kohVibe.focusSession', (s: Session) => focus(s)),
    // The new views' click: the id alone, resolved here.
    vscode.commands.registerCommand(ENGINE_COMMANDS.focusById, async (id: unknown) => {
      if (typeof id !== 'string') return;
      const s = await rowOf(id);
      if (s !== undefined) await focus(s);
    }),
    // « Mark as unread » (19/11). The reducer only takes it for a conversation at rest.
    vscode.commands.registerCommand(ENGINE_COMMANDS.markUnread, async (node: unknown) => {
      const id = sessionIdOfNode(node);
      const s = id === undefined ? undefined : await rowOf(id);
      if (s !== undefined) await deps.markUnread(s);
    }),
    /**
     * The moon: closes the tab and leaves the conversation on the dashboard.
     *
     * The confirmation is the trash's, word for word in intent, because the
     * act underneath is the same one: closing a tab ends the conversation
     * behind it (close/close.ts). What the moon promises is about the ROW, not
     * about the agent — it stays in its folder, greyed, and a click reopens
     * it. Promising more would be a lie the first time someone put a working
     * conversation to sleep and found it stopped.
     */
    vscode.commands.registerCommand(ENGINE_COMMANDS.sleep, async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      const s = tabSession(await deps.read(id), deps.restored(id));
      // Already asleep, or gone: the menu should not even have offered this.
      if (s === undefined || s.endedAt !== undefined) return;
      if (
        needsConfirmation(s.status) &&
        (await vscode.window.showWarningMessage(
          vscode.l10n.t('Put « {0} » to sleep? This conversation is still active — closing its tab ends it.', sessionLabel(s)),
          { modal: true },
          vscode.l10n.t('Put to sleep'),
        )) === undefined
      ) {
        return;
      }
      await deps.requestSleep(s).catch(() => {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: could not put « {0} » to sleep.', sessionLabel(s)));
      });
    }),
    /**
     * The trash on a live conversation. The three-part decision — nothing to
     * close, ask first, route — belongs to `requestCloseSession`
     * (close/close.ts) and is tested there.
     */
    vscode.commands.registerCommand(ENGINE_COMMANDS.close, async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      // A dormant tab is closable too: over an ended file, the tab is the
      // thing to close, and the file goes with it.
      const s = tabSession(await deps.read(id), deps.restored(id));
      // Already gone from the spool: nothing to close, and nothing to remove.
      if (s === undefined) return;
      await requestCloseSession(s, {
        confirm: async (target) =>
          (await vscode.window.showWarningMessage(
            vscode.l10n.t('Close « {0} »? This conversation is still active — closing its tab ends it.', sessionLabel(target)),
            { modal: true },
            vscode.l10n.t('Close'),
          )) !== undefined,
        route: (target) => deps.requestClose(target),
        archive: deps.archive,
        forget: deps.forget,
      }).catch(() => {
        // Surfaced, never swallowed: the click would otherwise do and say
        // nothing at all.
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: could not close « {0} ».', sessionLabel(s)));
      });
    }),
    vscode.commands.registerCommand(ENGINE_COMMANDS.reopen, (entry: ClosedEntry) => deps.click.bringBack(entry)),
    /**
     * Copies the id of a conversation, from either view.
     *
     * The two trees do not share a node shape, and neither should have to know
     * about the other's: the id is asked of each in turn, and the first one
     * that recognises the row answers. A click that matches neither — the row
     * standing in for an empty list, a folder — leaves the clipboard alone
     * rather than writing something wrong into it.
     */
    vscode.commands.registerCommand('kohVibe.copySessionId', async (node: unknown) => {
      const id = sessionIdOfNode(node) ?? closedIdOfNode(node);
      if (id === undefined) return;
      await vscode.env.clipboard.writeText(id);
      // A notification would weigh more than the action it reports, and would
      // have to be dismissed. The status bar says it happened and withdraws.
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: conversation ID copied'), 3000);
    }),
    /**
     * Removes a conversation from the dashboard.
     *
     * Kills nothing: Claude Code runs in its own terminal, and this extension
     * only knows its traces. A conversation that is STILL ALIVE will
     * therefore reappear on its next event — or on the next Refresh, which
     * reads the process registry again. This is deliberate, and the menu
     * label says so (« remove from the list », not « close »), rather than
     * suggesting a stop that never happened.
     */
    vscode.commands.registerCommand('kohVibe.forgetSession', async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      await deps.forget(id).catch(() => {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: this conversation could not be removed.'));
      });
    }),
  ];
}
