import { describe, expect, it } from 'vitest';
import { pickSessionsFolder } from '../src/host/folder-pick';

const FOLDERS = [
  { id: 'f1', name: 'Shop' },
  { id: 'f2', name: 'Backend' },
];

describe('picking a folder of conversations for an artifact', () => {
  it('lists the folders in the list\'s order, the one it is in now marked, under a question', async () => {
    const shown: { items: { label: string; description: string }[]; placeHolder: string }[] = [];
    const picked = await pickSessionsFolder(FOLDERS, 'f2', (m) => m, async (items, placeHolder) => {
      shown.push({ items: items.map((i) => ({ label: i.label, description: i.description })), placeHolder });
      return items[0];
    });
    expect(picked).toEqual({ id: 'f1', name: 'Shop' });
    expect(shown).toEqual([{ items: [{ label: 'Shop', description: '' }, { label: 'Backend', description: '●' }], placeHolder: 'Put in which Sessions folder?' }]);
  });

  it('picks nothing when the list is closed, and asks nothing when there is no folder', async () => {
    let asked = 0;
    const pick = async (): Promise<undefined> => {
      asked += 1;
      return undefined;
    };
    expect(await pickSessionsFolder(FOLDERS, undefined, (m) => m, pick)).toBeUndefined();
    expect(await pickSessionsFolder([], undefined, (m) => m, pick)).toBeUndefined();
    expect(asked).toBe(1);
  });
});
