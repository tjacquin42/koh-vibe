import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { tableOf } from '../../src/process/scan';
import type { SessionProcess } from '../../src/process/classify';
import { hostActions, type HostActions, type HostActionsDeps } from '../src/host/host-actions';
import { runMenu } from '../src/host/menus';
import { Preferences } from '../src/host/preferences';
import { hostSay } from '../src/host/say';
import type { ActionResult } from '../src/shared/actions';
import type { Snapshot } from '../src/shared/protocol';
import { recorded } from './stubs/vscode';
import { makeHome } from './home';

let home: string;
let killed: SessionProcess[][];

function wire(over: Partial<HostActionsDeps> = {}): HostActions {
  const state = new Map<string, unknown>();
  const prefs = new Preferences({ get: (k) => state.get(k), update: (k, v) => {
      state.set(k, v);
      return Promise.resolve();
    },
  }, () => 'en');
  return hostActions({
    home,
    prefs,
    t: hostSay(() => 'en', '/no-bundle'),
    cloud: {
      renameArtifact: async () => true,
      pinArtifact: async () => true,
      deleteArtifact: async () => true,
      runRoutine: async () => true,
      setRoutineEnabled: async () => true,
      routine: async () => undefined,
      refresh: async () => undefined,
    },
    processes: {
      table: async () => tableOf([{ pid: 100, ppid: 1, elapsed: 60, rss: 2048, cpu: 0, command: 'claude' }, { pid: 101, ppid: 100, elapsed: 50, rss: 4096, cpu: 0, command: 'node mcp.js' }]),
      live: async () => new Map([['a', { pid: 100, sessionId: 'a', cwd: '/work/a', entrypoint: 'cli' }]]),
    },
    kill: (targets) => {
      killed.push([...targets]);
      return targets.length;
    },
    engineRuns: async () => true,
    artifacts: { where: () => 'browser', hasBrowser: async () => false, open: async () => undefined },
    tidy: async () => ({ ok: true, count: 0 }),
    hub: { refresh: async () => undefined, current: undefined },
    openCockpit: () => undefined,
    reloadViews: () => undefined,
    ...over,
  });
}

beforeEach(async () => {
  recorded.reset();
  home = await makeHome();
  killed = [];
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('a refusal said the way the view would say it', () => {
  it('says nothing for what went through', () => {
    wire().menuDeps.report({ ok: true });
    expect(recorded.warnings).toEqual([]);
  });

  it.each([
    ['engine', 'Koh-Vibe: Koh-Vibe’s engine did not start, so this cannot be done. The « Koh-Vibe » output says why.'],
    ['cloud', 'Koh-Vibe: claude.ai did not take it (signed out, or refused). The « Koh-Vibe » output says why.'],
    ['stale', 'Koh-Vibe: That changed in the meantime: nothing was done.'],
    ['failed', 'Koh-Vibe: That did not go through. Nothing was changed.'],
  ] as const)('warns, for « %s », in the editor’s own box', (error, said) => {
    const result: ActionResult = { ok: false, error };
    wire().menuDeps.report(result);
    expect(recorded.warnings.map((w) => w.message)).toEqual([said]);
  });
});

describe('ending processes', () => {
  it('asks first, in a modal that lists what dies with it, and ends them only on a yes', async () => {
    const { act } = wire();
    recorded.answers.push('Terminate');
    expect(await act({ kind: 'process.kill', pid: 101 })).toEqual({ ok: true });
    expect(recorded.warnings).toHaveLength(1);
    expect(recorded.warnings[0]).toMatchObject({ modal: true, items: ['Terminate'] });
    expect(killed.flat().map((p) => p.pid)).toEqual([101]);
  });

  it('ends nothing when the box is dismissed', async () => {
    expect(await wire().act({ kind: 'process.kill', pid: 101 })).toEqual({ ok: true });
    expect(recorded.warnings).toHaveLength(1);
    expect(killed).toEqual([]);
  });

  it('says it changed, without asking, for a process that is gone', async () => {
    expect(await wire().act({ kind: 'process.kill', pid: 999 })).toEqual({ ok: false, error: 'stale' });
    expect(recorded.warnings).toEqual([]);
  });
});

describe('the tidying agent’s rules', () => {
  it('opens the rules file, made if it was not there', async () => {
    expect(await wire().act({ kind: 'tidy.rules', mode: 'open' })).toEqual({ ok: true });
    const file = join(home, 'rules', 'artifacts.md');
    expect(recorded.documents).toEqual([file]);
    expect(await readFile(file, 'utf8')).toContain('Koh-Vibe artifact tidying');
  });

  it('opens a conversation, left unsent, that asks which rule to add', async () => {
    const opened: unknown[][] = [];
    recorded.commands.set('claude-vscode.editor.open', (...args: unknown[]) => void opened.push(args));
    expect(await wire().act({ kind: 'tidy.rules', mode: 'add' })).toEqual({ ok: true });
    expect(opened).toHaveLength(1);
    const [session, prompt] = opened[0] ?? [];
    expect(session).toBeUndefined();
    expect(prompt).toEqual(expect.stringContaining(join(home, 'rules', 'artifacts.md')));
    expect(prompt).toEqual(expect.stringContaining('Artifact tidying rule'));
  });
});

describe('adapting the editor’s colours', () => {
  it('says so when it is done, and says the colours are back even when there was nothing to give back', async () => {
    const { act } = wire();
    expect(await act({ kind: 'theme.ide', mode: 'restore' })).toEqual({ ok: true });
    expect(recorded.infos).toEqual(['Koh-Vibe: the editor’s colours are back as they were.']);
    expect(recorded.config.has('workbench.colorCustomizations')).toBe(false);
    await act({ kind: 'theme.ide', mode: 'adapt' });
    expect(recorded.infos.at(-1)).toContain('now wears Koh-Vibe’s colours');
    expect(recorded.config.has('workbench.colorCustomizations')).toBe(true);
  });
});

describe('an artifact filed from its right-click', () => {
  it('is offered the folders of conversations the views show now', async () => {
    const offered: string[] = [];
    vi.spyOn(vscode.window, 'showQuickPick').mockImplementation((async (items: readonly { label: string }[]) => {
      offered.push(...items.map((i) => i.label));
      return items[1];
    }) as never);
    const folders = [
      { id: 'f1', name: 'Shop', sessionIds: [] },
      { id: 'f2', name: 'Backend', sessionIds: [] },
    ];
    const host = wire({ hub: { refresh: async () => undefined, current: { folders } as unknown as Snapshot } });
    expect(await host.menuDeps.pickFolder(undefined)).toEqual({ id: 'f2', name: 'Backend' });
    expect(offered).toEqual(['Shop', 'Backend']);
  });
});

describe('an artifact opened from its right-click', () => {
  it('opens where the line chose, not where the settings say', async () => {
    const opened: string[] = [];
    const host = wire({ artifacts: { where: () => 'browser', hasBrowser: async () => true, open: async (slug, where) => void opened.push(`${slug}:${where ?? 'settings'}`) } });
    const row = { webviewSection: 'kvnArtifact', kvnSlug: '11111111-2222-4333-8444-555555555555' };
    await runMenu('artifact.openEditor', row, host.menuDeps);
    await runMenu('artifact.openBrowser', row, host.menuDeps);
    await runMenu('artifact.open', row, host.menuDeps);
    expect(opened).toEqual(['11111111-2222-4333-8444-555555555555:editor', '11111111-2222-4333-8444-555555555555:browser', '11111111-2222-4333-8444-555555555555:settings']);
  });
});
