import * as vscode from 'vscode';
import { applyDrop, createGroupCommand, fileArtifactsCommand, fileSessionCommand, reorderGroupsCommand, runGroupAction } from '../groups/commands';
import { readGroups } from '../groups/store';

/** A page of claude.ai, as a folder of the Sessions view records it. */
export interface FiledPage {
  slug: string;
  title: string;
}

export interface FilingDeps {
  groupsPath: string;
  /** The live title of a page, when the Artifacts view has read it. */
  artifactTitle(slug: string): string | undefined;
  /** Draws the list again at once: a folder must fill on screen without waiting for the next round. */
  render(): Promise<void>;
  newId(): string;
}

/** What lands in a folder of the Sessions view: by a drop, from a menu, or straight from the folder's own button. */
export interface Filing {
  /** Conversations dropped on a folder, or out of theirs (`groupId === undefined`), in the order of the drop. */
  sessionsDropped(sessionIds: readonly string[], groupId: string | undefined, order: readonly string[]): Promise<void>;
  /** Folders dropped before another one, or at the end. */
  groupsDropped(groupIds: readonly string[], beforeId: string | undefined): Promise<void>;
  /** Pages dropped on a folder, or out of theirs. */
  artifactsDropped(slugs: readonly string[], groupId: string | undefined): Promise<void>;
  /** The conversation a folder's « new session » just opened. */
  fileSession(sessionId: string, groupId: string): Promise<void>;
  fileArtifacts(items: readonly FiledPage[], groupId: string | undefined): Promise<void>;
  /** Asks which folder the pages go in — a new one included, so the gesture works on a list with no folder yet. */
  fileInFolder(items: readonly FiledPage[]): Promise<void>;
}

export function folderFiling(deps: FilingDeps): Filing {
  const { groupsPath } = deps;
  const failed = (message: string): void => void vscode.window.showErrorMessage(message);

  const fileArtifacts = async (items: readonly FiledPage[], groupId: string | undefined): Promise<void> => {
    await runGroupAction(
      () => fileArtifactsCommand(groupsPath, items, groupId),
      () => void vscode.window.showWarningMessage(vscode.l10n.t('Koh-Vibe: could not file the artifacts.')),
    );
    await deps.render();
  };

  return {
    // Never a direct write: `applyDrop` goes through `updateGroups`, which
    // merges with what another window wrote meanwhile (groups/commands.ts).
    sessionsDropped: async (sessionIds, groupId, order) => {
      await applyDrop(groupsPath, sessionIds, groupId, order);
      await deps.render();
    },
    groupsDropped: async (groupIds, beforeId) => {
      await reorderGroupsCommand(groupsPath, groupIds, beforeId);
      await deps.render();
    },
    // An unknown title keeps what the file already records.
    artifactsDropped: (slugs, groupId) =>
      fileArtifacts(
        slugs.map((slug) => ({ slug, title: deps.artifactTitle(slug) ?? '' })),
        groupId,
      ),
    fileSession: async (sessionId, groupId) => {
      await runGroupAction(() => fileSessionCommand(groupsPath, sessionId, groupId), failed);
      await deps.render();
    },
    fileArtifacts,
    fileInFolder: async (items) => {
      const state = await readGroups(groupsPath);
      const picked = await vscode.window.showQuickPick(
        [
          ...state.groups.map((g) => ({ label: `$(symbol-folder) ${g.name}`, id: g.id })),
          { label: `$(new-folder) ${vscode.l10n.t('New folder…')}`, id: undefined },
        ],
        { placeHolder: vscode.l10n.t('Put in which Sessions folder?') },
      );
      if (picked === undefined) return;
      let groupId = picked.id;
      if (groupId === undefined) {
        const label = await vscode.window.showInputBox({ prompt: vscode.l10n.t('Folder name') });
        if (label === undefined) return;
        const id = deps.newId();
        let made = false;
        await runGroupAction(async () => {
          await createGroupCommand(groupsPath, label, () => id);
          made = true;
        }, failed);
        if (!made) return;
        groupId = id;
      }
      await fileArtifacts(items, groupId);
    },
  };
}
