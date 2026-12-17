/**
 * What a right-click item that needs more than a click shows next (17/12):
 * a name to type, a colour, a folder to pick, a yes. It shows in the menu
 * itself, in Koh-Vibe's style — never in a box of the editor — and says the
 * same as the row's « ⋯ ». Pure: what the menu draws and what it sends are
 * decided here, from the row's context and the snapshot.
 */
import { FOLDER_COLOR_IDS, MAX_NAME, MAX_TITLE, type Action, type FolderColor } from '../../../src/shared/actions';
import type { MenuStep } from '../../../src/shared/menus';
import type { Snapshot } from '../../../src/shared/protocol';
import type { Translate } from '../i18n';

export type StepPlan =
  | { kind: 'rename'; initial: string; max: number; apply(name: string): Action | undefined }
  | { kind: 'color'; current: FolderColor | undefined; apply(color: FolderColor | null): Action }
  | { kind: 'confirm'; text: string; yes: string; danger: boolean; action: Action; done?: string }
  | { kind: 'pick'; options: { label: string; current: boolean; action: Action }[] };

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** A name typed: trimmed, not empty, not too long, not the one it had — else nothing to send. */
function typed(name: string, was: string, max: number): string | undefined {
  const clean = name.trim();
  return clean.length === 0 || clean.length > max || clean === was ? undefined : clean;
}

/** The plan of `step` on the row whose `data-kv-menu` is `context`; `undefined` when the row lacks what it needs. */
export function stepPlan(step: MenuStep, context: Readonly<Record<string, unknown>>, snapshot: Snapshot, t: Translate): StepPlan | undefined {
  const section = context['webviewSection'];
  const folderId = text(context['kvnFolderId']);
  const sessionId = text(context['kvnSessionId']);
  const slug = text(context['kvnSlug']);
  const routineId = text(context['kvnRoutineId']);
  const name = text(context['kvnName']);
  const title = typeof context['kvnTitle'] === 'string' ? context['kvnTitle'] : '';
  const current = FOLDER_COLOR_IDS.find((c) => c === context['kvnColor']);
  switch (step) {
    case 'rename':
      if (section === 'kvnFolder' && folderId !== undefined && name !== undefined) {
        return { kind: 'rename', initial: name, max: MAX_NAME, apply: (n) => wrap(typed(n, name, MAX_NAME), (to) => ({ kind: 'folder.rename', id: folderId, name: to })) };
      }
      if (section === 'kvnArtifact' && slug !== undefined) {
        return { kind: 'rename', initial: title, max: MAX_TITLE, apply: (n) => wrap(typed(n, title, MAX_TITLE), (to) => ({ kind: 'artifact.rename', slug, title: to })) };
      }
      if (section === 'kvnArtProject' && name !== undefined) {
        const slugs = (snapshot.artifacts?.items ?? []).filter((a) => a.project === name).map((a) => a.slug);
        return { kind: 'rename', initial: name, max: MAX_NAME, apply: (n) => wrap(typed(n, name, MAX_NAME), (to) => ({ kind: 'artifact.renameProject', from: name, to, slugs })) };
      }
      return undefined;
    case 'color':
      if (section === 'kvnFolder' && folderId !== undefined) return { kind: 'color', current, apply: (color) => ({ kind: 'folder.color', id: folderId, color }) };
      if (section === 'kvnSession' && sessionId !== undefined) return { kind: 'color', current, apply: (color) => ({ kind: 'session.color', id: sessionId, color }) };
      return undefined;
    case 'delete':
      if (section === 'kvnFolder' && folderId !== undefined) {
        const n = snapshot.folders.find((f) => f.id === folderId)?.sessionIds.length ?? 0;
        return { kind: 'confirm', text: t('folder.deleteConfirm', { name: name ?? '', n }), yes: t('folder.delete'), danger: true, action: { kind: 'folder.delete', id: folderId } };
      }
      if (section === 'kvnArtifact' && slug !== undefined) {
        const shown = title || t('artifacts.untitled');
        return {
          kind: 'confirm',
          text: t('artifacts.deleteConfirm', { name: shown }),
          yes: t('artifacts.delete'),
          danger: true,
          action: { kind: 'artifact.delete', slug },
          done: t('artifacts.deleted', { name: shown }),
        };
      }
      return undefined;
    case 'run':
      if (section !== 'kvnRoutine' || routineId === undefined) return undefined;
      return {
        kind: 'confirm',
        text: t('routines.runConfirm', { name: name ?? routineId }),
        yes: t('routines.run'),
        danger: false,
        action: { kind: 'routine.run', id: routineId },
        done: t('routines.launched', { name: name ?? routineId }),
      };
    case 'folder': {
      if (section !== 'kvnArtifact' || slug === undefined) return undefined;
      const options = snapshot.folders.map((f) => ({ label: f.name, current: f.id === folderId, action: { kind: 'artifact.folder', slug, title, folder: f.id } satisfies Action }));
      return { kind: 'pick', options: folderId === undefined ? options : [...options, { label: t('artifacts.noFolder'), current: false, action: { kind: 'artifact.folder', slug, title } }] };
    }
  }
}

function wrap(name: string | undefined, make: (name: string) => Action): Action | undefined {
  return name === undefined ? undefined : make(name);
}

/**
 * The rows that rename on their own line (17/12): a folder's title, a
 * project's, an artifact of the Artifacts tab. Each says in its
 * `data-kv-menu` which one it is (`kvnRow`); « Rename… » asks it to turn its
 * title into the field, as its « ⋯ » does. A row with none — an artifact
 * filed in a folder of conversations — is renamed in the menu instead.
 */
const renamers = new Map<string, () => void>();

/** `start` answers for the row `key` until the returned function is called. */
export function registerRenamer(key: string, start: () => void): () => void {
  renamers.set(key, start);
  return () => {
    if (renamers.get(key) === start) renamers.delete(key);
  };
}

/** Turns the right-clicked row's title into its field; false when that row cannot. */
export function renameInRow(context: Readonly<Record<string, unknown>>): boolean {
  const key = context['kvnRow'];
  const start = typeof key === 'string' ? renamers.get(key) : undefined;
  if (start === undefined) return false;
  start();
  return true;
}
