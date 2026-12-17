import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '../../src/extension';
import { tableOf } from '../../src/process/scan';
import type { TranscriptStats } from '../../src/transcript/reader';
import { Preferences } from '../src/host/preferences';
import { SnapshotSource, type SourceDeps } from '../src/host/snapshot-source';
import { ViewState } from '../src/host/view-state';
import { makeHome, NOW } from './home';

let home: string;
let view: ViewState;
let refreshes: number;
let cloudAsks: string[];

function source(over: Partial<SourceDeps> = {}): SnapshotSource {
  const engine: Engine = { transcripts: new Map<string, TranscriptStats>(), named: Promise.resolve() };
  return new SnapshotSource({
    home,
    prefs: new Preferences({ get: () => undefined, update: () => Promise.resolve() }, () => 'en'),
    view,
    cloud: {
      refresh: async (what, force) => {
        cloudAsks.push(`${what}:${force}`);
      },
    },
    artifacts: { where: () => 'browser', hasBrowser: async () => false, open: async () => undefined },
    engine: Promise.resolve(engine),
    processes: { table: async () => tableOf([]), live: async () => new Map() },
    transcriptsDir: join(home, 'no-transcripts'),
    rulesFile: join(home, 'rules', 'artifacts.md'),
    claudeSettingsFile: () => join(home, 'claude-settings.json'),
    activeTab: { current: async () => undefined, restored: async () => new Set() },
    editor: { name: 'Code', showTabs: () => 'single', focused: () => true },
    refresh: async () => {
      refreshes++;
    },
    ...over,
  });
}

beforeEach(async () => {
  home = await makeHome();
  view = new ViewState();
  refreshes = 0;
  cloudAsks = [];
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(home, { recursive: true, force: true });
});

describe('what the editor says goes into the snapshot', () => {
  it('carries the editor’s name, tab bar and focus', async () => {
    const snap = await source({ editor: { name: 'Cursor', showTabs: () => 'none', focused: () => false } }).build();
    expect(snap).toMatchObject({ editorTabs: 'none', focused: false, editor: { name: 'Cursor', integratedBrowser: false }, artifactOpen: 'browser', machineLook: 'bars', machineInCockpit: true, hooksInstalled: false });
  });
});

describe('what only one tab shows is read only while a view has it open', () => {
  it('asks claude.ai again only for the lists a view shows', async () => {
    await source().build();
    expect(cloudAsks).toEqual([]);
    view.show({}, 'routines');
    await source().build();
    expect(cloudAsks).toEqual(['routines:false']);
  });

  it('reads the spending only on the Usage tab, at most every 30 seconds, and shows it with the next build', async () => {
    const transcripts = join(home, 'no-transcripts', 'proj');
    await mkdir(transcripts, { recursive: true });
    await writeFile(join(transcripts, '11111111-1111-4111-8111-111111111111.jsonl'), '');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const s = source();
    expect((await s.build()).spend).toBeUndefined();
    // The first build also asked for another, for the names.
    const base = refreshes;

    view.show({}, 'usage');
    expect((await s.build()).spend).toBeUndefined();
    await vi.waitFor(() => expect(refreshes).toBe(base + 1));
    expect((await s.build()).spend).toBeDefined();

    // Within the 30 seconds: shown again, not read again.
    vi.setSystemTime(NOW + 29_000);
    await s.build();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(refreshes).toBe(base + 1);
    vi.setSystemTime(NOW + 31_000);
    await s.build();
    await vi.waitFor(() => expect(refreshes).toBe(base + 2));
  });
});

describe('the transcripts are read only while a cockpit is open', () => {
  it('has no activity without one, and has it with one', async () => {
    const s = source();
    expect((await s.build()).activity).toBeUndefined();
    view.cockpitOpen = true;
    expect((await s.build()).activity).toEqual({ sessions: [], feed: [] });
    view.closeCockpit();
    expect((await s.build()).activity).toBeUndefined();
  });
});

describe('a cockpit that is hidden', () => {
  it('keeps what it showed, reads nothing new, and reads again the moment it is seen', async () => {
    const dir = join(home, 'no-transcripts', 'proj');
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'b.jsonl');
    const at = new Date().toISOString();
    const line = (text: string): string => `${JSON.stringify({ type: 'user', timestamp: at, cwd: '/work/b', message: { content: text } })}\n`;
    await writeFile(file, line('First'));
    const s = source();
    view.cockpitOpen = true;
    const prompts = async (): Promise<number | undefined> => (await s.build()).activity?.sessions.find((x) => x.id === 'b')?.tail.length;
    expect(await prompts()).toBe(1);

    view.cockpitHidden = true;
    await writeFile(file, line('First') + line('Second'));
    // Still shown, as it was: the page is not on screen, and the transcripts are not read for it.
    expect(await prompts()).toBe(1);

    view.cockpitHidden = false;
    expect(await prompts()).toBe(2);
  });
});

describe('the readings of a build', () => {
  it('are asked together, the two reads of the memento kept in one chain', async () => {
    const log: string[] = [];
    const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
    await source({
      artifacts: {
        where: () => 'browser',
        hasBrowser: async () => {
          log.push('browser:start');
          await later();
          log.push('browser:end');
          return false;
        },
        open: async () => undefined,
      },
      activeTab: {
        current: async () => {
          log.push('current:start');
          await later();
          log.push('current:end');
          return undefined;
        },
        restored: async () => {
          log.push('restored');
          return new Set();
        },
      },
    }).build();
    // Both began before either ended; `restored` only once `current` had read.
    expect(log.slice(0, 2).sort()).toEqual(['browser:start', 'current:start']);
    expect(log.indexOf('restored')).toBeGreaterThan(log.indexOf('current:end'));
  });
});

describe('the first list', () => {
  it('waits for the engine to have gone over the transcripts, then asks for a build of its own', async () => {
    let goneOver: () => void = () => undefined;
    const named = new Promise<void>((resolve) => (goneOver = resolve));
    const s = source({ engine: Promise.resolve({ transcripts: new Map(), named }) });
    let built = false;
    const first = s.build().then(() => (built = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(built).toBe(false);
    goneOver();
    await first;
    expect(refreshes).toBe(1);
  });
});
