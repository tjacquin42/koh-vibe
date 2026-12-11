import * as vscode from 'vscode';
import { artifactUrl } from '../artifacts/model';
import type { ClosedEntry } from '../closed/model';
import { ENGINE_COMMANDS } from '../commands';
import type { SearchItem, SearchTarget } from './search';
import { folderArtifactOfNode, groupIdOfNode } from './tree';

export interface ListCommandDeps {
  /** The installer shipped with the package, by its absolute path: the terminal it runs in can have any current directory. */
  installScript: string;
  /**
   * Brings back whatever still runs — a row removed by mistake included — and
   * tells what no longer does; says which conversations it found again.
   */
  refresh(): Promise<string[]>;
  /** A new conversation, filed in a folder when one is named. */
  newSession(groupId: string | undefined): Promise<void>;
  /** What the search lists: the conversations of the list, the pages filed in its folders, the recently closed. */
  results(): SearchItem[];
  /** Shows and selects the row of a result, so the eye lands where it lives. */
  showRow(target: Exclude<SearchTarget, { kind: 'closed' }>): Promise<void>;
  bringBack(entry: ClosedEntry): Promise<void>;
  /** Takes a page out of its folder of the Sessions view. */
  unfileArtifact(slug: string): Promise<void>;
  /** Asks Anthropic for the usage now, and draws; `false` when it could not be read. */
  refreshUsage(): Promise<boolean>;
}

/** The gestures on the list as a whole, rather than on one of its rows. */
export function registerListCommands(deps: ListCommandDeps): vscode.Disposable[] {
  const inTerminal = (commandLine: string): void => {
    const terminal = vscode.window.createTerminal('Koh-Vibe');
    terminal.sendText(commandLine);
    terminal.show();
  };
  return [
    // Says what it found only when it found something: a refresh that changes
    // nothing has nothing to announce.
    vscode.commands.registerCommand('kohVibe.refresh', async () => {
      const added = await deps.refresh();
      if (added.length === 0) return;
      void vscode.window.showInformationMessage(
        added.length === 1
          ? vscode.l10n.t('Koh-Vibe: one conversation found again')
          : vscode.l10n.t('Koh-Vibe: {0} conversations found again', added.length),
      );
    }),
    // The spinning icon shown in place of Refresh while a rescan runs. A
    // command because a title button has to be one; it does nothing on
    // purpose, and package.json keeps it disabled.
    vscode.commands.registerCommand('kohVibe.rescanning', () => undefined),
    vscode.commands.registerCommand(ENGINE_COMMANDS.installHooks, () => inTerminal(`node "${deps.installScript}"`)),
    vscode.commands.registerCommand('kohVibe.uninstallHooks', () => inTerminal(`node "${deps.installScript}" --uninstall`)),
    vscode.commands.registerCommand(ENGINE_COMMANDS.newSession, () => deps.newSession(undefined)),
    vscode.commands.registerCommand(ENGINE_COMMANDS.newSessionInFolder, (node: unknown) => deps.newSession(groupIdOfNode(node))),
    // A tree view has no text field of its own: the quick pick is the search
    // box VSCode offers.
    vscode.commands.registerCommand('kohVibe.searchSessions', async () => {
      const picked = await vscode.window.showQuickPick<SearchItem>(deps.results(), {
        placeHolder: vscode.l10n.t('Search a conversation, a folder, a project…'),
        matchOnDescription: true,
        matchOnDetail: true,
      });
      const target = picked?.target;
      if (target === undefined) return;
      if (target.kind === 'closed') {
        await deps.bringBack(target.entry);
        return;
      }
      // The row first, then it opens, as a click on it would.
      await deps.showRow(target);
      if (target.kind === 'session') await vscode.commands.executeCommand('kohVibe.focusSession', target.session);
      else void vscode.env.openExternal(vscode.Uri.parse(artifactUrl(target.slug)));
    }),
    vscode.commands.registerCommand('kohVibe.unfileFolderArtifact', async (node: unknown) => {
      const filed = folderArtifactOfNode(node);
      if (filed !== undefined) await deps.unfileArtifact(filed.slug);
    }),
    vscode.commands.registerCommand('kohVibe.refreshUsage', async () => {
      if (await deps.refreshUsage()) return;
      void vscode.window.showInformationMessage(vscode.l10n.t('Koh-Vibe: usage unavailable — Anthropic unreachable, or keychain access denied.'));
    }),
  ];
}
