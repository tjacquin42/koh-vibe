import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { readGroups } from '../src/groups/store';
import { groupsFile } from '../src/paths';
import { folderFiling, type Filing } from '../src/ui/folder-filing';
import { quickPick } from './stubs/vscode';

let home: string;
let log: string[];
let filing: Filing;

const state = () => readGroups(groupsFile(home));

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'koh-filing-'));
  log = [];
  writeFileSync(
    groupsFile(home),
    JSON.stringify({
      version: 1,
      groups: [
        { id: 'g1', name: 'VIDEO', order: 0 },
        { id: 'g2', name: 'PRO', order: 1 },
      ],
      assignments: {},
      sessionOrder: {},
      artifacts: {},
    }),
  );
  filing = folderFiling({
    groupsPath: groupsFile(home),
    artifactTitle: (slug) => (slug === 'a1' ? 'Read by the Artifacts view' : undefined),
    render: async () => void log.push('render'),
    newId: () => 'made',
  });
  quickPick.choose = () => undefined;
  vi.restoreAllMocks();
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe('what is dropped on a folder, or filed in one', () => {
  it('files the conversations dropped and keeps the order of the drop, then draws', async () => {
    await filing.sessionsDropped(['s2', 's1'], 'g1', ['s2', 's1']);
    const s = await state();
    expect(s.assignments).toEqual({ s2: 'g1', s1: 'g1' });
    expect(s.sessionOrder['g1']).toEqual(['s2', 's1']);
    expect(log).toEqual(['render']);
  });

  it('moves a folder before another, then draws', async () => {
    await filing.groupsDropped(['g2'], 'g1');
    expect((await state()).groups.map((g) => g.id)).toEqual(['g2', 'g1']);
    expect(log).toEqual(['render']);
  });

  it('files a conversation a folder just opened, and leaves it loose when the folder is gone meanwhile', async () => {
    await filing.fileSession('s1', 'g2');
    await filing.fileSession('s2', 'deleted-since');
    expect((await state()).assignments).toEqual({ s1: 'g2' });
    expect(log).toEqual(['render', 'render']);
  });

  it('says so when the folders cannot be written, and still draws', async () => {
    // A path under a regular file: nothing can be read or written there.
    const broken = folderFiling({
      groupsPath: join(groupsFile(home), 'groups.json'),
      artifactTitle: () => undefined,
      render: async () => void log.push('render'),
      newId: () => 'made',
    });
    const failed = vi.spyOn(vscode.window, 'showErrorMessage');
    const warned = vi.spyOn(vscode.window, 'showWarningMessage');
    await broken.fileSession('s1', 'g1');
    expect(failed).toHaveBeenCalledOnce();
    await broken.fileArtifacts([{ slug: 'a1', title: '' }], 'g1');
    expect(String(warned.mock.calls[0]?.[0])).toContain('could not file the artifacts');
    expect(log).toEqual(['render', 'render']);
  });

  it('files dropped pages under the title the Artifacts view read, and none when it has not', async () => {
    await filing.artifactsDropped(['a1', 'a2'], 'g1');
    expect((await state()).artifacts).toEqual({ a1: { group: 'g1', title: 'Read by the Artifacts view' }, a2: { group: 'g1', title: '' } });
    await filing.artifactsDropped(['a1'], undefined);
    expect(Object.keys((await state()).artifacts)).toEqual(['a2']);
  });

  it('asks which folder, and files nothing when the question is closed', async () => {
    const asked: unknown[][] = [];
    quickPick.choose = (items) => {
      asked.push([...items]);
      return undefined;
    };
    await filing.fileInFolder([{ slug: 'a1', title: 'T' }]);
    // Every folder, then the way to make one: the gesture works on a list with no folder yet.
    expect(asked[0]).toMatchObject([{ id: 'g1' }, { id: 'g2' }, { id: undefined }]);
    expect((await state()).artifacts).toEqual({});
    expect(log).toEqual([]);
  });

  it('makes the folder asked for, then files the pages in it', async () => {
    quickPick.choose = (items) => items.at(-1);
    vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('NEW');
    await filing.fileInFolder([{ slug: 'a1', title: 'T' }]);
    const s = await state();
    expect(s.groups.map((g) => g.name)).toEqual(['VIDEO', 'PRO', 'NEW']);
    expect(s.artifacts).toEqual({ a1: { group: 'made', title: 'T' } });
  });

  it('files nothing when the new folder gets no name, or one the model refuses', async () => {
    quickPick.choose = (items) => items.at(-1);
    const named = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue(undefined);
    await filing.fileInFolder([{ slug: 'a1', title: 'T' }]);
    const said = vi.spyOn(vscode.window, 'showErrorMessage');
    named.mockResolvedValue('   ');
    await filing.fileInFolder([{ slug: 'a1', title: 'T' }]);
    expect(said).toHaveBeenCalledOnce();
    const s = await state();
    expect(s.groups).toHaveLength(2);
    expect(s.artifacts).toEqual({});
  });
});
