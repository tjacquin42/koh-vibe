import * as vscode from 'vscode';
import { ENGINE_COMMANDS } from '../commands';
import { colorGroupCommand, createGroupCommand, deleteGroupCommand, renameGroupCommand, runGroupAction } from '../groups/commands';
import type { Group } from '../groups/model';
import { addRulePrompt, ensureRulesFile } from '../groups/rules';
import { readGroups } from '../groups/store';
import { colorChoice, GROUP_COLORS, NO_COLOR_LABEL } from './colors';
import { groupIdOfNode } from './tree';

export interface FolderCommandDeps {
  groupsPath: string;
  home: string;
  /** Draws the list again once the folders moved. */
  render(): Promise<void>;
  /** A new conversation filed in a folder, with the start of a prompt in its input (store/new-session.ts). */
  newSession(groupId: string, prompt: string): Promise<void>;
  /** The folder as the list shows it while a colour is being tried, and back to what it holds (ui/tree.ts). */
  preview: { set(groupId: string, color: string | undefined): void; clear(): void };
  newId(): string;
}

/**
 * The gestures on a folder: make one, rename it, colour it, delete it, give
 * it rules. Each takes the row it was chosen on — VSCode passes the element
 * as it is — and does nothing without one.
 */
export function registerFolderCommands(deps: FolderCommandDeps): vscode.Disposable[] {
  const { groupsPath } = deps;

  /**
   * Writes the folders, then draws them. Whatever the write throws — an empty
   * name above all, which the model refuses on purpose — becomes a message,
   * never an unhandled rejection (groups/commands.ts `runGroupAction`).
   */
  const change = async (action: () => Promise<unknown>): Promise<void> => {
    await runGroupAction(action, (message) => void vscode.window.showErrorMessage(message));
    await deps.render();
  };

  /** The folder of a row, as the file holds it now — or none: no row, or a folder gone meanwhile. */
  const folderOf = async (node: unknown): Promise<Group | undefined> => {
    const id = groupIdOfNode(node);
    return id === undefined ? undefined : (await readGroups(groupsPath)).groups.find((g) => g.id === id);
  };

  return [
    vscode.commands.registerCommand('kohVibe.newGroup', async () => {
      const label = await vscode.window.showInputBox({
        prompt: vscode.l10n.t('Folder name'),
        placeHolder: vscode.l10n.t('Personal'),
      });
      await change(() => createGroupCommand(groupsPath, label, deps.newId));
    }),
    vscode.commands.registerCommand('kohVibe.renameGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id === undefined) return;
      const label = await vscode.window.showInputBox({ prompt: vscode.l10n.t('New folder name') });
      await change(() => renameGroupCommand(groupsPath, id, label));
    }),
    vscode.commands.registerCommand('kohVibe.deleteGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id !== undefined) await change(() => deleteGroupCommand(groupsPath, id));
    }),
    /**
     * The folder colour picker, which shows each colour ON THE FOLDER as the
     * highlighted entry moves.
     *
     * A built `QuickPick` rather than `showQuickPick`, for that one reason:
     * only the built form reports the entry under the cursor before anything
     * is confirmed. And it is needed, because a list of colour NAMES is the
     * only list VSCode can render — quick pick labels take codicons but never
     * a colour, so nothing in the list itself can show what "Indigo" looks
     * like under the current theme. The folder shows it instead.
     *
     * The preview writes nothing: it is an overlay held by the view
     * (ui/colors.ts), so closing the list without choosing restores what the
     * folder held, and no other window ever sees it.
     */
    vscode.commands.registerCommand('kohVibe.colorGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id === undefined) return;
      const items: vscode.QuickPickItem[] = [{ label: NO_COLOR_LABEL }, ...GROUP_COLORS.map((c) => ({ label: c.label }))];
      const picker = vscode.window.createQuickPick();
      picker.items = items;
      picker.placeholder = vscode.l10n.t('Folder colour');
      // Opens on the colour the folder already has, so the list says what it
      // is today before saying what it could be.
      const current = (await folderOf(node))?.color;
      const currentLabel = GROUP_COLORS.find((c) => c.id === current)?.label ?? NO_COLOR_LABEL;
      picker.activeItems = items.filter((i) => i.label === currentLabel);
      // The accepted label, and nothing else: every way out of the list that is
      // not a choice — Escape, a click elsewhere — leaves this `undefined`,
      // which `colorChoice` already reads as "closed without choosing".
      let accepted: string | undefined;
      picker.onDidChangeActive((active) => {
        const seen = colorChoice(active[0]?.label);
        // A label the palette does not know previews nothing rather than
        // clearing the folder, the same rule `colorChoice` applies to a choice.
        if (seen.kind === 'set') deps.preview.set(id, seen.color);
      });
      picker.onDidAccept(() => {
        accepted = picker.selectedItems[0]?.label;
        picker.hide();
      });
      await new Promise<void>((resolve) => {
        picker.onDidHide(() => {
          picker.dispose();
          resolve();
        });
        picker.show();
      });
      // Before the write, and on every road out: the folder goes back to what
      // it holds, and the write below — if there is one — is what changes it.
      deps.preview.clear();
      // Closing the list erases nothing: the distinction lives in colorChoice.
      const choice = colorChoice(accepted);
      if (choice.kind !== 'cancel') await change(() => colorGroupCommand(groupsPath, id, choice.color));
    }),
    // A folder's rules (groups/rules.ts): added by a conversation opened for
    // it — filed in the folder, the skill named — or written by hand.
    vscode.commands.registerCommand(ENGINE_COMMANDS.addFolderRule, async (node: unknown) => {
      const group = await folderOf(node);
      if (group !== undefined) await deps.newSession(group.id, addRulePrompt(group.name, group.id));
    }),
    vscode.commands.registerCommand(ENGINE_COMMANDS.openFolderRules, async (node: unknown) => {
      const group = await folderOf(node);
      if (group === undefined) return;
      try {
        const path = await ensureRulesFile(deps.home, group.id, group.name);
        await vscode.window.showTextDocument(vscode.Uri.file(path));
      } catch {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: could not open the rules of « {0} ».', group.name));
      }
    }),
  ];
}
