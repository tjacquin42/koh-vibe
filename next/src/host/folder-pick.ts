import type { Say } from './say';

interface FolderItem {
  label: string;
  /** « ● » on the folder the artifact is in now. */
  description: string;
  id: string;
}

/**
 * The editor's picker over the folders of conversations, in the list's order:
 * the folder picked, by its id and the name to say it by; `undefined` when the
 * picker was dismissed — or when there is no folder to pick, and then nothing
 * is asked.
 */
export async function pickSessionsFolder(
  folders: readonly { id: string; name: string }[],
  current: string | undefined,
  t: Say,
  pick: (items: FolderItem[], placeHolder: string) => Thenable<FolderItem | undefined>,
): Promise<{ id: string; name: string } | undefined> {
  if (folders.length === 0) return undefined;
  const items = folders.map((f) => ({ label: f.name, description: f.id === current ? '●' : '', id: f.id }));
  const picked = await pick(items, t('Put in which Sessions folder?'));
  return picked === undefined ? undefined : { id: picked.id, name: picked.label };
}
