import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { readGroups } from '../../src/groups/store';
import { readSettings } from '../../src/settings/store';
import type { Action } from '../src/shared/actions';
import { runAction, SESSION_COMMAND_IDS, type ActionDeps } from '../src/host/actions';
import { readArtifactProjects } from '../../src/artifacts/projects-store';
import type { SessionProcess } from '../../src/process/classify';
import type { Routine } from '../../src/routines/model';
import type { CloudActions } from '../src/host/cloud';
import { DEFAULT_TUNE } from '../src/shared/theme';
import { makeHome } from './home';

let home: string;
let calls: unknown[][];
let copied: string[];
let n: number;

function deps(over: Partial<ActionDeps> = {}): ActionDeps {
  return {
    groupsFile: join(home, 'groups.json'),
    settingsFile: join(home, 'settings.json'),
    newId: () => `new-${++n}`,
    engineRuns: async () => true,
    run: async (cmd, ...args) => {
      calls.push([cmd, ...args]);
    },
    copy: async (text) => {
      copied.push(text);
    },
    artifactProjectsFile: join(home, 'artifact-projects.json'),
    open: (url) => calls.push(['open', url]),
    cloud: fakeCloud(),
    locate: async (pid) => (pid === proc.pid ? { proc, among: [proc, child] } : undefined),
    confirmKill: async () => true,
    kill: (targets) => {
      killed.push(...targets.map((t) => t.pid));
      return targets.length;
    },
    setEditorTabs: async (mode) => {
      calls.push(['editorTabs', mode]);
    },
    setLanguage: async (choice) => {
      calls.push(['language', choice]);
    },
    tidy: async () => ({ ok: true, count: 2 }),
    setTidyAsk: async (ask) => {
      calls.push(['tidyAsk', ask]);
    },
    tidyRules: async (mode) => {
      calls.push(['tidyRules', mode]);
    },
    setTheme: async (theme) => {
      calls.push(['theme', theme]);
    },
    ideTheme: async (mode) => {
      calls.push(['ideTheme', mode]);
    },
    setArtifactOpen: async (where) => {
      calls.push(['artifactOpen', where]);
    },
    setMachineInCockpit: async (on) => {
      calls.push(['machineInCockpit', on]);
    },
    setMachineLook: async (look) => {
      calls.push(['machineLook', look]);
    },
    ...over,
  };
}

const proc: SessionProcess = { pid: 400, ppid: 1, elapsed: 60, rss: 1_000, cpu: 0, command: 'node vite --port 5173', depth: 1, label: 'vite', kind: 'work' };
const child: SessionProcess = { pid: 401, ppid: 400, elapsed: 60, rss: 1_000, cpu: 0, command: 'esbuild --service', depth: 2, label: 'esbuild', kind: 'work' };
let killed: number[];
let cloudLog: string[];
let routine: Routine | undefined;

function fakeCloud(over: Partial<CloudActions> = {}): CloudActions {
  const log = (line: string, ok = true) => {
    cloudLog.push(line);
    return Promise.resolve(ok);
  };
  return {
    renameArtifact: (slug, title) => log(`rename ${slug} ${title}`),
    pinArtifact: (slug, pinned) => log(`pin ${slug} ${pinned}`),
    deleteArtifact: (slug) => log(`delete ${slug}`),
    runRoutine: (id) => log(`run ${id}`),
    setRoutineEnabled: (id, enabled) => log(`enabled ${id} ${enabled}`),
    routine: async () => routine,
    refresh: async (what, force) => {
      cloudLog.push(`refresh ${what} ${force}`);
    },
    ...over,
  };
}

const run = (a: Action, over: Partial<ActionDeps> = {}) => runAction(a, deps(over));
const groups = () => readGroups(join(home, 'groups.json'));

beforeEach(async () => {
  home = await makeHome();
  calls = [];
  copied = [];
  n = 0;
  killed = [];
  cloudLog = [];
  routine = { id: 'r1', name: 'Daily', enabled: true, fired: false, cron: '0 7 * * *', repos: [] };
});

describe('a conversation’s own colour and pin (17/12)', () => {
  it('writes them in the folders’ file, and takes them away', async () => {
    expect(await run({ kind: 'session.color', id: 'a', color: 'pink' })).toEqual({ ok: true });
    expect(await run({ kind: 'session.pin', id: 'a', pinned: true })).toEqual({ ok: true });
    expect((await groups()).sessionMarks?.['a']).toEqual({ color: 'pink', pinned: true });
    await run({ kind: 'session.color', id: 'a', color: null });
    await run({ kind: 'session.pin', id: 'a', pinned: false });
    expect((await groups()).sessionMarks?.['a']).toBeUndefined();
  });
});

describe('folders, written through the engine’s stores', () => {
  it('creates, renames, colors and deletes a folder', async () => {
    expect(await run({ kind: 'folder.create', name: 'Video' })).toEqual({ ok: true });
    expect((await groups()).groups.map((g) => g.name)).toEqual(['First', 'Second', 'Video']);
    await run({ kind: 'folder.rename', id: 'new-1', name: 'Videos' });
    await run({ kind: 'folder.color', id: 'new-1', color: 'pink' });
    expect((await groups()).groups.at(-1)).toMatchObject({ id: 'new-1', name: 'Videos', color: 'pink' });
    await run({ kind: 'folder.color', id: 'g1', color: null });
    expect((await groups()).groups[0]?.color).toBeUndefined();
    await run({ kind: 'folder.delete', id: 'g1' });
    const after = await groups();
    expect(after.groups.map((g) => g.id)).toEqual(['g2', 'new-1']);
    // Its conversations stay, out of any folder.
    expect(after.assignments['a']).toBeUndefined();
  });

  it('moves folders and files conversations in one write each', async () => {
    await run({ kind: 'folder.move', ids: ['g2'], before: 'g1' });
    expect((await groups()).groups.map((g) => g.id)).toEqual(['g2', 'g1']);
    await run({ kind: 'session.file', ids: ['c'], folder: 'g1', order: ['c', 'a', 'b'] });
    const s = await groups();
    expect(s.assignments['c']).toBe('g1');
    expect(s.sessionOrder['g1']).toEqual(['c', 'a', 'b']);
    await run({ kind: 'session.file', ids: ['c'], order: ['c'] });
    expect((await groups()).assignments['c']).toBeUndefined();
  });

  it('keeps what another window wrote meanwhile, like any other window', async () => {
    const file = join(home, 'groups.json');
    const raw = JSON.parse(await readFile(file, 'utf8')) as { groups: { id: string; name: string; order: number }[] };
    raw.groups.push({ id: 'other', name: 'From another window', order: 2 });
    await writeFile(file, JSON.stringify(raw));
    await run({ kind: 'folder.rename', id: 'g1', name: 'Renamed' });
    expect((await groups()).groups.map((g) => g.name)).toEqual(['Renamed', 'Second', 'From another window']);
  });
});

describe('settings, written through the engine’s store', () => {
  it('toggles and sets the volume in the units the settings file keeps', async () => {
    await run({ kind: 'setting.toggle', key: 'persistent', on: false });
    await run({ kind: 'setting.volume', percent: 75 });
    const s = await readSettings(join(home, 'settings.json'));
    expect(s.persistent).toBe(false);
    expect(s.volume).toBe(0.75);
    // Untouched fields survive: the animation was off to begin with.
    expect(s.animate).toBe(false);
  });

  it('keeps whether the machine’s meters show at the foot of the cockpit (09/12)', async () => {
    await run({ kind: 'setting.machineInCockpit', on: false });
    expect(calls).toContainEqual(['machineInCockpit', false]);
  });

  it('keeps how the machine’s meters are drawn (09/12)', async () => {
    await run({ kind: 'setting.machineLook', look: 'rings' });
    expect(calls).toContainEqual(['machineLook', 'rings']);
  });

  it('keeps where artifacts open (15/11)', async () => {
    await run({ kind: 'setting.artifactOpen', where: 'editor' });
    expect(calls).toContainEqual(['artifactOpen', 'editor']);
  });
});

describe('what is handed to the editor', () => {
  it('hands the tab bar mode, the language and the colours on, as they come', async () => {
    const theme = { current: DEFAULT_TUNE, slots: [null, null, null, null] };
    expect(await run({ kind: 'setting.editorTabs', mode: 'none' })).toEqual({ ok: true });
    expect(await run({ kind: 'setting.language', choice: 'fr' })).toEqual({ ok: true });
    expect(await run({ kind: 'theme.set', theme })).toEqual({ ok: true });
    expect(await run({ kind: 'theme.ide', mode: 'restore' })).toEqual({ ok: true });
    expect(calls).toEqual([['editorTabs', 'none'], ['language', 'fr'], ['theme', theme], ['ideTheme', 'restore']]);
  });

  it('reports what the editor throws', async () => {
    expect(await run({ kind: 'setting.language', choice: 'fr' }, { setLanguage: () => Promise.reject(new Error('x')) })).toEqual({ ok: false, error: 'failed' });
  });
});

describe('what goes through the engine’s commands', () => {
  it('hands conversation actions to the engine with the node shape its menus pass', async () => {
    await run({ kind: 'session.command', command: 'sleep', id: 'a' });
    await run({ kind: 'session.command', command: 'close', id: 'a' });
    // In no folder too: shown unread again, wherever it is (19/11).
    await run({ kind: 'session.command', command: 'unread', id: 'c' });
    await run({ kind: 'session.new', folder: 'g1' });
    await run({ kind: 'session.new' });
    await run({ kind: 'folder.rules', id: 'g1', mode: 'add' });
    await run({ kind: 'folder.rules', id: 'g1', mode: 'open' });
    expect(calls).toEqual([
      [SESSION_COMMAND_IDS.sleep, { kind: 'session', session: { id: 'a' } }],
      [SESSION_COMMAND_IDS.close, { kind: 'session', session: { id: 'a' } }],
      ['kohVibe.markUnread', { kind: 'session', session: { id: 'c' } }],
      ['kohVibe.newSessionInGroup', { kind: 'group', group: { id: 'g1' } }],
      ['kohVibe.newSession'],
      ['kohVibe.addFolderRule', { kind: 'group', group: { id: 'g1' } }],
      ['kohVibe.openFolderRules', { kind: 'group', group: { id: 'g1' } }],
    ]);
  });

  it('never puts to sleep a conversation in no folder: only a filed one has a row to keep', async () => {
    // « c » is in no folder (test/home.ts); the view offers no moon there (15/11).
    expect(await run({ kind: 'session.command', command: 'sleep', id: 'c' })).toEqual({ ok: false, error: 'stale' });
    expect(calls).toEqual([]);
    // Closing it is still fine.
    expect(await run({ kind: 'session.command', command: 'close', id: 'c' })).toEqual({ ok: true });
  });

  it('installs the hooks through the engine, and says when it is not there', async () => {
    expect(await run({ kind: 'hooks.install' })).toEqual({ ok: true });
    expect(calls).toEqual([['kohVibe.installHooks']]);
    expect(await run({ kind: 'hooks.install' }, { engineRuns: async () => false })).toEqual({ ok: false, error: 'engine' });
  });

  it('says the engine did not start rather than doing it behind its back', async () => {
    expect(await run({ kind: 'session.command', command: 'sleep', id: 'a' }, { engineRuns: async () => false })).toEqual({ ok: false, error: 'engine' });
    expect(calls).toEqual([]);
  });

  it('reports a command that throws', async () => {
    expect(await run({ kind: 'session.new' }, { run: async () => Promise.reject(new Error('x')) })).toEqual({ ok: false, error: 'failed' });
  });

  it('copies an id without the engine', async () => {
    expect(await run({ kind: 'session.copyId', id: 'a' }, { engineRuns: async () => false })).toEqual({ ok: true });
    expect(copied).toEqual(['a']);
  });
});

describe('claude.ai, through the engine’s API functions', () => {
  it('renames, pins and deletes, then reads the list again', async () => {
    await run({ kind: 'artifact.rename', slug: 'x', title: 'New' });
    await run({ kind: 'artifact.pin', slug: 'x', pinned: false });
    await run({ kind: 'artifact.delete', slug: 'x' });
    expect(cloudLog).toEqual(['rename x New', 'refresh artifacts true', 'pin x false', 'refresh artifacts true', 'delete x', 'refresh artifacts true']);
  });

  it('says claude.ai refused, and still re-reads the list', async () => {
    const r = await run({ kind: 'artifact.delete', slug: 'x' }, { cloud: fakeCloud({ deleteArtifact: async () => false }) });
    expect(r).toEqual({ ok: false, error: 'cloud' });
    expect(cloudLog).toEqual(['refresh artifacts true']);
  });

  it('runs and pauses a routine only as the freshest list allows', async () => {
    expect(await run({ kind: 'routine.run', id: 'r1' })).toEqual({ ok: true });
    expect(await run({ kind: 'routine.pause', id: 'r1', paused: true })).toEqual({ ok: true });
    // Already running: resuming is stale.
    expect(await run({ kind: 'routine.pause', id: 'r1', paused: false })).toEqual({ ok: false, error: 'stale' });
    routine = { id: 'r1', name: 'Once', enabled: false, fired: true, repos: [] };
    expect(await run({ kind: 'routine.run', id: 'r1' })).toEqual({ ok: false, error: 'stale' });
    // A spent one-shot is never resumed: it might run at once.
    expect(await run({ kind: 'routine.pause', id: 'r1', paused: false })).toEqual({ ok: false, error: 'stale' });
    expect(cloudLog.filter((l) => !l.startsWith('refresh'))).toEqual(['run r1', 'enabled r1 false']);
  });

  it('makes an artifacts folder by hand, renames it empty, and deletes it — filing nothing (16/11)', async () => {
    const file = join(home, 'artifact-projects.json');
    expect(await run({ kind: 'artifact.newProject', name: 'Veille' })).toEqual({ ok: true });
    expect((await readArtifactProjects(file)).folders).toEqual(['Veille']);
    // Empty, it has no artifact to carry its new name: the name alone moves.
    await run({ kind: 'artifact.renameProject', from: 'Veille', to: 'Watch', slugs: [] });
    expect((await readArtifactProjects(file)).folders).toEqual(['Watch']);
    await run({ kind: 'artifact.project', slugs: ['x'], project: 'watch' });
    await run({ kind: 'artifact.deleteProject', name: 'Watch' });
    const after = await readArtifactProjects(file);
    expect(after.folders).toBeUndefined();
    // What was filed in it stays filed: the project lasts as long as it holds something.
    expect(after.filed).toMatchObject({ x: 'Watch' });
  });

  it('files pages in a project and in a Sessions folder, both shared between windows', async () => {
    await run({ kind: 'artifact.project', slugs: ['x', 'y'], project: 'Koh' });
    const projects = await readArtifactProjects(join(home, 'artifact-projects.json'));
    // The engine files under the project's key; its display name comes back from the key.
    expect(projects.filed).toMatchObject({ x: 'koh', y: 'koh' });
    await run({ kind: 'artifact.folder', slug: 'x', title: 'Plan', folder: 'g1' });
    expect((await groups()).artifacts['x']).toMatchObject({ group: 'g1', title: 'Plan' });
  });

  it('asks claude.ai again now, whichever list is asked for', async () => {
    expect(await run({ kind: 'cloud.refresh', what: 'routines' })).toEqual({ ok: true });
    await run({ kind: 'cloud.refresh', what: 'artifacts' });
    expect(cloudLog).toEqual(['refresh routines true', 'refresh artifacts true']);
  });

  it('keeps the order the projects were dragged into, and the order of a folder’s artifacts', async () => {
    await run({ kind: 'artifact.orderProjects', order: ['Veille', 'Koh'] });
    expect((await readArtifactProjects(join(home, 'artifact-projects.json'))).order).toEqual(['Veille', 'Koh']);
    await run({ kind: 'artifact.folder', slug: 'x', title: 'Plan', folder: 'g1' });
    await run({ kind: 'artifact.folder', slug: 'y', title: 'Notes', folder: 'g1' });
    await run({ kind: 'artifact.folderOrder', folder: 'g1', slugs: ['y', 'x'] });
    expect((await groups()).artifactOrder?.['g1']).toEqual(['y', 'x']);
  });

  it('takes a page out of its Sessions folder when no folder is given', async () => {
    await run({ kind: 'artifact.folder', slug: 'x', title: 'Plan', folder: 'g1' });
    expect((await groups()).artifacts['x']).toMatchObject({ group: 'g1' });
    await run({ kind: 'artifact.folder', slug: 'x', title: 'Plan' });
    expect((await groups()).artifacts['x']).toBeUndefined();
  });

  it('copies links and opens a routine', async () => {
    await run({ kind: 'artifact.copyLink', slug: 'x' });
    await run({ kind: 'routine.copyLink', id: 'r1' });
    await run({ kind: 'routine.open', id: 'r1' });
    expect(copied).toEqual(['https://claude.ai/artifact/x', 'https://claude.ai/code/routines/r1']);
    expect(calls).toEqual([['open', 'https://claude.ai/code/routines/r1']]);
  });
});

describe('processes', () => {
  it('kills what the fresh reading finds, children included, once confirmed', async () => {
    expect(await run({ kind: 'process.kill', pid: 400 })).toEqual({ ok: true });
    // Deepest first, the process itself last (src/process/kill.ts): a parent killed alone leaves orphans.
    expect(killed).toEqual([401, 400]);
  });

  it('kills nothing when cancelled, or when the pid is no longer one of ours', async () => {
    await run({ kind: 'process.kill', pid: 400 }, { confirmKill: async () => false });
    expect(await run({ kind: 'process.kill', pid: 999 })).toEqual({ ok: false, error: 'stale' });
    expect(killed).toEqual([]);
  });

  it('copies a pid or a command line', async () => {
    await run({ kind: 'process.copy', pid: 400, what: 'pid' });
    await run({ kind: 'process.copy', pid: 400, what: 'command' });
    expect(copied[0]).toBe('400');
    expect(copied[1]).toContain('vite');
  });

  it('copies nothing for a process that is gone, or whose command is empty', async () => {
    expect(await run({ kind: 'process.copy', pid: 999, what: 'pid' })).toEqual({ ok: false, error: 'stale' });
    const blank: SessionProcess = { ...proc, pid: 402, command: '   ' };
    const found = { locate: async () => ({ proc: blank, among: [blank] }) };
    expect(await run({ kind: 'process.copy', pid: 402, what: 'command' }, found)).toEqual({ ok: false, error: 'stale' });
    expect(copied).toEqual([]);
  });
});

describe('the tidying agent, from the view', () => {
  it('runs it and keeps its settings', async () => {
    expect(await run({ kind: 'artifact.tidy' })).toEqual({ ok: true, count: 2 });
    await run({ kind: 'tidy.settings', ask: false });
    await run({ kind: 'tidy.rules', mode: 'add' });
    await run({ kind: 'tidy.rules', mode: 'open' });
    expect(calls).toEqual([
      ['tidyAsk', false],
      ['tidyRules', 'add'],
      ['tidyRules', 'open'],
    ]);
  });
});
