import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type { CloudRequest, CloudResponse } from '../src/cloud/request';
import { readArtifactProjects } from '../src/artifacts/projects-store';
import { artifactProjectsFile, artifactsFile, routinesFile } from '../src/paths';
import { registerCloudViews, type CloudViews } from '../src/ui/cloud-views';
import { clipboardWrites, openedUrls, quickPick, registeredCommands, treeViews } from './stubs/vscode';

let home: string;
let log: string[];
let sent: CloudRequest[];
let answer: (req: CloudRequest) => CloudResponse | undefined;
let subscriptions: { dispose(): void }[];
let views: CloudViews;

const NOW = Date.now();
const routine = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `Routine ${id}`, enabled: true, fired: false, repos: [], cron: '0 9 * * 1-5', nextRunAt: NOW + 3_600_000, ...over });
const artifact = (slug: string, title: string, pinned = false) => ({ slug, title, pinned, updatedAt: NOW - 60_000 });

/** A list as any window last read it, fresh: nothing is asked of claude.ai to show it. */
const cache = (file: string, items: unknown[]): void => writeFileSync(file, JSON.stringify({ version: 1, at: NOW, truncated: false, items }));

const run = (command: string, ...args: unknown[]): unknown => {
  const found = registeredCommands.find((c) => c.command === command);
  if (found === undefined) throw new Error(`${command} was not registered`);
  return found.callback(...args);
};
const routineRow = (id: string): unknown => ({ kind: 'routine', routine: { id } });
const artifactRow = (slug: string): unknown => ({ kind: 'artifact', artifact: { slug } });
const viewOf = (id: string) => {
  const view = treeViews.find((v) => v.viewId === id);
  if (view === undefined) throw new Error(`${id} was not created`);
  return view;
};

/** Both views open and drawn from their caches. */
async function open(): Promise<void> {
  viewOf('kohVibe.routines').setVisible(true);
  viewOf('kohVibe.artifacts').setVisible(true);
  await views.render();
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'koh-cloud-views-'));
  log = [];
  sent = [];
  answer = () => ({ status: 200, body: undefined });
  subscriptions = [];
  registeredCommands.length = 0;
  treeViews.length = 0;
  clipboardWrites.length = 0;
  openedUrls.length = 0;
  quickPick.choose = () => undefined;
  vi.restoreAllMocks();
  cache(routinesFile(home), [routine('r1'), routine('paused', { enabled: false })]);
  cache(artifactsFile(home), [artifact('a1', 'Notebook'), artifact('a2', 'Budget', true)]);
  views = registerCloudViews(
    { subscriptions } as unknown as vscode.ExtensionContext,
    home,
    async () => void log.push('render'),
    async (items) => void log.push(`folder:${items.map((i) => `${i.slug}=${i.title}`).join(',')}`),
    undefined,
    () => ({
      credentials: async () => ({ token: 'tok', organization: 'org-1' }),
      send: async (req) => {
        sent.push(req);
        return answer(req);
      },
    }),
  );
});

afterEach(() => {
  for (const s of subscriptions) s.dispose();
  rmSync(home, { recursive: true, force: true });
});

const calls = (): string[] => sent.map((r) => `${r.method} ${new URL(r.url).pathname}`);

describe('the cloud views — nothing is asked while they are folded', () => {
  it('reads no list, and sends nothing, until a view is opened', async () => {
    await views.render();
    expect(views.artifactTitle('a1')).toBeUndefined();
    viewOf('kohVibe.artifacts').setVisible(true);
    await views.render();
    expect(views.artifactTitle('a1')).toBe('Notebook');
    expect(sent).toEqual([]);
  });

  it('draws again the moment a view is opened', () => {
    viewOf('kohVibe.routines').setVisible(true);
    viewOf('kohVibe.artifacts').setVisible(true);
    viewOf('kohVibe.artifacts').setVisible(false);
    expect(log).toEqual(['render', 'render']);
  });

  it('asks claude.ai again on Refresh, whatever the age of the list', async () => {
    await run('kohVibe.refreshRoutines');
    await run('kohVibe.refreshArtifacts');
    expect(calls()).toEqual(['GET /v1/code/triggers', 'GET /api/frame/frames']);
    expect(log).toEqual(['render', 'render']);
  });
});

describe('the commands of a routine row', () => {
  it('open it on claude.ai and copy its link', async () => {
    await run('kohVibe.openRoutine', routineRow('r1'));
    await run('kohVibe.copyRoutineLink', routineRow('r1'));
    expect(openedUrls).toEqual(['https://claude.ai/code/routines/r1']);
    expect(clipboardWrites).toEqual(['https://claude.ai/code/routines/r1']);
  });

  it('run it only after a yes that names it, then offer the page where the run shows', async () => {
    await open();
    const asked = vi.spyOn(vscode.window, 'showWarningMessage');
    await run('kohVibe.runRoutine', routineRow('r1'));
    expect(String(asked.mock.calls[0]?.[0])).toContain('Routine r1');
    expect(calls().filter((c) => c.startsWith('POST'))).toEqual([]);

    asked.mockImplementation(async (...args: unknown[]) => args.at(-1) as never);
    const offered = vi.spyOn(vscode.window, 'showInformationMessage').mockImplementation(async (...args: unknown[]) => args.at(-1) as never);
    await run('kohVibe.runRoutine', routineRow('r1'));
    expect(calls().filter((c) => c.startsWith('POST'))).toEqual(['POST /v1/code/triggers/r1/run']);
    expect(String(offered.mock.calls[0]?.[0])).toContain('launched');
    await vi.waitFor(() => expect(openedUrls).toEqual(['https://claude.ai/code/routines/r1']));
  });

  it('pause an active one and resume a paused one, as the list on screen knows them', async () => {
    await open();
    await run('kohVibe.pauseRoutine', routineRow('r1'));
    await run('kohVibe.resumeRoutine', routineRow('paused'));
    const changed = sent.filter((r) => r.method !== 'GET').map((r) => `${new URL(r.url).pathname} ${JSON.stringify(r.body)}`);
    expect(changed).toEqual(['/v1/code/triggers/r1 {"enabled":false}', '/v1/code/triggers/paused {"enabled":true}']);
  });

  it('do nothing for a row the list on screen no longer holds', async () => {
    await open();
    await run('kohVibe.runRoutine', routineRow('gone'));
    await run('kohVibe.pauseRoutine', routineRow('gone'));
    expect(sent).toEqual([]);
  });
});

describe('the commands of an artifact row', () => {
  it('open it and copy its link', async () => {
    await run('kohVibe.openArtifact', artifactRow('a1'));
    await run('kohVibe.copyArtifactLink', artifactRow('a1'));
    expect(openedUrls).toEqual(['https://claude.ai/artifact/a1']);
    expect(clipboardWrites).toEqual(['https://claude.ai/artifact/a1']);
  });

  it('rename it from its title on screen, pin it and unpin it', async () => {
    await open();
    const box = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Carnet');
    await run('kohVibe.renameArtifact', artifactRow('a1'));
    expect(box.mock.calls[0]?.[0]).toMatchObject({ value: 'Notebook' });
    await run('kohVibe.pinArtifact', artifactRow('a1'));
    await run('kohVibe.unpinArtifact', artifactRow('a2'));
    expect(calls().filter((c) => !c.startsWith('GET'))).toEqual(['POST /api/frame/retitle/a1', 'POST /api/frame/favorite/a1', 'DELETE /api/frame/favorite/a2']);
  });

  it('offer the page on claude.ai when it refuses the change', async () => {
    await open();
    answer = (req) => (req.method === 'GET' ? { status: 200, body: undefined } : { status: 403, body: undefined });
    const warned = vi.spyOn(vscode.window, 'showWarningMessage').mockImplementation(async (...args: unknown[]) => args.at(-1) as never);
    await run('kohVibe.pinArtifact', artifactRow('a1'));
    expect(warned).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(openedUrls).toEqual(['https://claude.ai/artifact/a1']));
  });

  it('file the row clicked — or the whole selection it is part of — under the project picked', async () => {
    await open();
    // Every project, then a new one, then « Other »: the last but one makes a project.
    quickPick.choose = (items) => items.at(-2);
    vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Finance');
    await run('kohVibe.fileArtifact', artifactRow('a1'), [artifactRow('a1'), artifactRow('a2')]);
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({ a1: 'Finance', a2: 'Finance' });
    // A row outside the selection moves alone — here to « Other », the last entry.
    quickPick.choose = (items) => items.at(-1);
    await run('kohVibe.fileArtifact', artifactRow('a1'), [artifactRow('a2')]);
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({ a1: null, a2: 'Finance' });
  });

  it('leave everything where it is when the choice is dropped', async () => {
    await open();
    await run('kohVibe.fileArtifact', artifactRow('a1'), undefined);
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({});
  });

  it('hand the pages to a folder of the Sessions view with the titles on screen', async () => {
    await open();
    await run('kohVibe.fileArtifactInFolder', artifactRow('a1'), [artifactRow('a1'), artifactRow('a2')]);
    expect(log).toContain('folder:a1=Notebook,a2=Budget');
  });

  it('rename a project with the pages it holds, and leave it alone for the same name or none', async () => {
    writeFileSync(artifactProjectsFile(home), JSON.stringify({ version: 1, filed: { a1: 'Finance' }, aliases: {} }));
    await open();
    const box = vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Finance');
    await run('kohVibe.renameArtifactProject', { kind: 'project', project: 'Finance' });
    box.mockResolvedValue(undefined);
    await run('kohVibe.renameArtifactProject', { kind: 'project', project: 'Finance' });
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({ a1: 'Finance' });
    box.mockResolvedValue('Money');
    await run('kohVibe.renameArtifactProject', { kind: 'project', project: 'Finance' });
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({ a1: 'Money' });
  });

  it('warn, and still draw, when the projects cannot be written', async () => {
    await open();
    // Unreadable as a file and unwritable as one: a folder sits where it should be.
    rmSync(artifactProjectsFile(home), { force: true });
    const warned = vi.spyOn(vscode.window, 'showWarningMessage');
    mkdirSync(artifactProjectsFile(home));
    quickPick.choose = (items) => items.at(-2);
    vi.spyOn(vscode.window, 'showInputBox').mockResolvedValue('Finance');
    log = [];
    await run('kohVibe.fileArtifact', artifactRow('a1'), undefined);
    expect(String(warned.mock.calls[0]?.[0])).toContain('could not file the artifacts');
    expect(log).toEqual(['render']);
  });
});

describe('a page a conversation just published', () => {
  it('is filed whether or not the view is open, so a view opened later finds it in its project', async () => {
    // Published from a repository, by a conversation working in one of its folders.
    mkdirSync(join(home, 'my-project', '.git'), { recursive: true });
    mkdirSync(join(home, 'my-project', 'src'));
    await views.filePublished([{ slug: 'p1', cwd: join(home, 'my-project', 'src') }]);
    expect((await readArtifactProjects(artifactProjectsFile(home))).filed).toEqual({ p1: 'my-project' });
  });
});
