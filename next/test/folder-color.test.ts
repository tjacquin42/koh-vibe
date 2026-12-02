import { describe, expect, it } from 'vitest';
import { FOLDER_COLOR_IDS } from '../src/shared/actions';
import { colorName, pickFolderColor } from '../src/host/folder-color';

const say = (m: string): string => m;

describe('the folder colour picker', () => {
  it('offers « No color » then the palette in its order, marking the colour the folder has', async () => {
    let offered: { label: string; description: string }[] = [];
    let asked = '';
    await pickFolderColor('red', say, async (items, placeHolder) => {
      offered = items;
      asked = placeHolder;
      return undefined;
    });
    expect(offered.map((i) => i.label)).toEqual(['No color', ...FOLDER_COLOR_IDS.map((c) => colorName(c, say))]);
    expect(offered.filter((i) => i.description === '●').map((i) => i.label)).toEqual(['Red']);
    expect(asked).toBe('Folder color');
  });

  it('marks « No color » for a folder with none', async () => {
    let marked: string[] = [];
    await pickFolderColor(undefined, say, async (items) => {
      marked = items.filter((i) => i.description === '●').map((i) => i.label);
      return undefined;
    });
    expect(marked).toEqual(['No color']);
  });

  it('answers the colour picked, null for none, and undefined when dismissed', async () => {
    expect(await pickFolderColor(undefined, say, async (items) => items[3])).toBe(FOLDER_COLOR_IDS[2]);
    expect(await pickFolderColor('blue', say, async (items) => items[0])).toBeNull();
    expect(await pickFolderColor('blue', say, async () => undefined)).toBeUndefined();
  });
});
