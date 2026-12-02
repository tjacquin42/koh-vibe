import { FOLDER_COLOR_IDS, type FolderColor } from '../shared/actions';
import type { Say } from './say';

/** A folder colour's name, as the classic picker says it (src/ui/colors.ts). */
export function colorName(id: FolderColor, t: Say): string {
  const names: Record<FolderColor, string> = {
    blue: t('Blue'),
    indigo: t('Indigo'),
    cyan: t('Cyan'),
    green: t('Green'),
    lime: t('Lime'),
    yellow: t('Yellow'),
    orange: t('Orange'),
    red: t('Red'),
    pink: t('Pink'),
    purple: t('Purple'),
  };
  return names[id];
}

interface ColorItem {
  label: string;
  /** « ● » on the colour the folder has now. */
  description: string;
  id: FolderColor | null;
}

/**
 * The editor's picker over « No color » and the palette: the colour picked,
 * `null` for none, `undefined` when the picker was dismissed.
 */
export async function pickFolderColor(current: string | undefined, t: Say, pick: (items: ColorItem[], placeHolder: string) => Thenable<ColorItem | undefined>): Promise<FolderColor | null | undefined> {
  const items: ColorItem[] = [
    { label: t('No color'), description: current === undefined ? '●' : '', id: null },
    ...FOLDER_COLOR_IDS.map((id) => ({ label: colorName(id, t), description: id === current ? '●' : '', id })),
  ];
  const picked = await pick(items, t('Folder color'));
  return picked === undefined ? undefined : picked.id;
}
