/**
 * The whole start-up, end to end: `activate()` against a real state directory,
 * a sidebar that says it is ready, a file changing under it, the cockpit
 * opening. Only `vscode` is faked (test/stubs/vscode.ts).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activate, COCKPIT_PANEL, SIDEBAR_VIEW, type Overrides } from '../src/host/extension';

import type { Engine } from '../../src/extension';
import type { TranscriptStats } from '../../src/transcript/reader';
import type { ProcessDeps } from '../src/host/processes';
import { readGroups } from '../../src/groups/store';
import { installHooks } from '../../src/hooks/installer';
import { tableOf } from '../../src/process/scan';
import type { HostMessage, MachineView } from '../src/shared/protocol';
import { ExtensionMode, FakePanel, FakeWebviewView, recorded, Uri, window } from './stubs/vscode';
import { fingerprint, makeHome, session } from './home';
import { DEFAULT_TUNE, KV_PALETTE, tuneHex } from '../src/shared/theme';

let home: string;
let subscriptions: { dispose(): unknown }[];
/** What this test replaces of the machine (extension.ts `Overrides`); set before `start`. */
let machine: Overrides;
const globalState = new Map<string, unknown>();
const savedHome = process.env['KOH_VIBE_HOME'];

function start(mode: ExtensionMode, extensionPath = '/ext'): void {
  subscriptions = [];
  const context = {
    extensionMode: mode,
    extensionPath,
    extensionUri: Uri.file('/ext'),
    extension: { packageJSON: { version: '0.0.1' } },
    subscriptions,
    globalState: {
      get: (k: string): unknown => globalState.get(k),
      update: (k: string, v: unknown): Promise<void> => {
        globalState.set(k, v);
        return Promise.resolve();
      },
    },
  };
  activate(context as unknown as vscode.ExtensionContext, machine);
}

function messages(view: FakeWebviewView): HostMessage[] {
  return view.webview.posted as HostMessage[];
}

function sidebar(): FakeWebviewView {
  const provider = recorded.providers.get(SIDEBAR_VIEW);
  if (provider === undefined) throw new Error('sidebar provider not registered');
  const view = new FakeWebviewView();
  provider.resolveWebviewView(view);
  return view;
}

/** The engine as the views see it: nothing drained, the transcripts gone over. */
function fakeEngine(over: Partial<Engine> = {}): Engine {
  return { transcripts: new Map<string, TranscriptStats>(), named: Promise.resolve(), ...over };
}

/** Conversation « c » of the fake home, given a transcript that names it « Carnet ». Returns the transcript's size. */
async function nameC(): Promise<number> {
  const transcript = join(home, 'no-transcripts', 'c.jsonl');
  const line = `${JSON.stringify({ type: 'custom-title', customTitle: 'Carnet' })}\n`;
  await mkdir(join(home, 'no-transcripts'), { recursive: true });
  await writeFile(transcript, line);
  const file = join(home, 'sessions', 'c.json');
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), transcriptPath: transcript }));
  return Buffer.byteLength(line);
}

const titleOfC = (m: HostMessage | undefined): string | undefined => (m?.type === 'init' ? m.snapshot.sessions.find((x) => x.id === 'c')?.title : undefined);

/** Never the machine's own counters: one reading, and a count of the times it is asked for. */
const READING: MachineView = { cores: [0.25, 0.75], cpu: 0.5, memory: { used: 8, total: 16 } };
let machineReads = 0;

/** Never the machine's own `ps`: a fixed table, and a count of the times it is read. */
const fakeProcs = { scans: 0 };
const deps: ProcessDeps = {
  table: async () => {
    fakeProcs.scans++;
    return tableOf([{ pid: 100, ppid: 1, elapsed: 60, rss: 2048, cpu: 0, command: 'claude' }, { pid: 101, ppid: 100, elapsed: 50, rss: 4096, cpu: 0, command: 'node mcp.js' }]);
  },
  live: async () => new Map([['a', { pid: 100, sessionId: 'a', cwd: '/work/a', entrypoint: 'cli' }]]),
};

beforeEach(async () => {
  recorded.reset();
  globalState.clear();
  fakeProcs.scans = 0;
  home = await makeHome();
  machineReads = 0;
  machine = {
    processes: deps,
    machine: {
      read: async () => {
        machineReads += 1;
        return READING;
      },
    },
    // Never the machine's own transcripts: an empty projects directory inside the fake home.
    transcripts: join(home, 'no-transcripts'),
    // Signed out, and a network that throws: no test reads the keychain or reaches claude.ai.
    cloud: { credentials: async () => undefined, send: () => Promise.reject(new Error('no network in tests')) },
    // Never the machine's own Claude Code settings.
    claudeSettings: join(home, 'claude-settings.json'),
    // A stand-in: no test runs the whole engine in the stubbed editor.
    engine: async () => fakeEngine(),
  };
  process.env['KOH_VIBE_HOME'] = home;
});

afterEach(async () => {
  for (const s of subscriptions) s.dispose();
  if (savedHome === undefined) delete process.env['KOH_VIBE_HOME'];
  else process.env['KOH_VIBE_HOME'] = savedHome;
  await rm(home, { recursive: true, force: true });
});

describe('activate', () => {
  it('registers the sidebar and the commands', () => {
    start(ExtensionMode.Production);
    expect([...recorded.providers.keys()]).toEqual([SIDEBAR_VIEW]);
    // Its two own: the right-click menus are drawn by the view, not the editor (21/11).
    expect([...recorded.commands.keys()].sort()).toEqual(['kohVibeNext.openCockpit', 'kohVibeNext.reload', 'kohVibeNext.shortcut']);
  });

  it('keeps the sidebar alive while another view container is shown', () => {
    // Without it the editor destroys the view on the way out and rebuilds it on
    // the way back — and it came back blank (16/11). The cockpit keeps its own too.
    start(ExtensionMode.Production);
    expect(recorded.providerOptions.get(SIDEBAR_VIEW)?.webviewOptions?.retainContextWhenHidden).toBe(true);
  });

  it('serves the built bundle outside a development host', () => {
    start(ExtensionMode.Production);
    const html = sidebar().webview.html;
    expect(html).toContain('dist/view/assets/main.js');
    expect(html).not.toContain('localhost');
  });

  it('serves the view from Vite in a development host', () => {
    start(ExtensionMode.Development);
    expect(sidebar().webview.html).toContain('http://localhost:5199/src/main.tsx');
  });

  it('sends the sidebar its context and the state on disk once it is ready', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    expect(messages(view)).toEqual([]);
    await view.webview.receive({ type: 'ready' });
    const first = messages(view)[0];
    expect(first?.type).toBe('init');
    if (first?.type !== 'init') return;
    expect(first.context).toMatchObject({ surface: 'sidebar', language: 'fr', version: '0.0.1' });
    expect(first.context.launch).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.snapshot.sessions).toHaveLength(4);
  });

  // 14/12: a click in the sidebar's page never made it the editor's focused
  // view, so its Cmd keys went to whatever had the focus before.
  it('marks the sidebar focused while its page says it has the focus, for its keys (package.json)', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'focus', focused: true });
    expect(recorded.contexts.get('kohVibeNext.sidebarFocused')).toBe(true);
    await view.webview.receive({ type: 'focus', focused: false });
    expect(recorded.contexts.get('kohVibeNext.sidebarFocused')).toBe(false);
    await view.webview.receive({ type: 'focus', focused: true });
    view.dispose();
    expect(recorded.contexts.get('kohVibeNext.sidebarFocused')).toBe(false);
  });

  it('follows a change on disk without writing anything itself', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    await writeFile(join(home, 'sessions', 'f.json'), JSON.stringify(session('f', { status: 'waiting' })));
    const afterOurWrite = await fingerprint(home);
    await vi.waitFor(
      () => {
        const last = messages(view).at(-1);
        expect(last?.type === 'snapshot' && last.snapshot.sessions.some((s) => s.id === 'f')).toBe(true);
      },
      // fs.watch usually answers within milliseconds, but macOS may drop an
      // event under load; the 5 s poll (watch.ts) then catches it. Waiting
      // past the poll keeps the test about following the disk, not about
      // which of the two paths did.
      { timeout: 7_000, interval: 50 },
    );
    expect(await fingerprint(home)).toBe(afterOurWrite);
  }, 10_000);

  it('opens one cockpit, inits it as the cockpit, and reveals it on the next ask', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    await view.webview.receive({ type: 'openCockpit', sessionId: 'a' });
    expect(recorded.panels).toHaveLength(1);
    const panel = recorded.panels[0];
    if (panel === undefined) return;
    expect(panel.viewType).toBe(COCKPIT_PANEL);
    await panel.webview.receive({ type: 'ready' });
    const init = (panel.webview.posted as HostMessage[])[0];
    expect(init?.type === 'init' && init.context.surface).toBe('cockpit');
    await view.webview.receive({ type: 'openCockpit' });
    expect(recorded.panels).toHaveLength(1);
    expect(panel.revealed).toBe(1);
    panel.dispose();
    await view.webview.receive({ type: 'openCockpit' });
    expect(recorded.panels).toHaveLength(2);
  });

  it('takes back the cockpit the editor restores after a reload, and reveals it rather than opening another', async () => {
    start(ExtensionMode.Production);
    const serializer = recorded.serializers.get(COCKPIT_PANEL);
    expect(serializer).toBeDefined();
    const restored = new FakePanel(COCKPIT_PANEL, 'Koh-Vibe');
    await serializer?.deserializeWebviewPanel(restored, undefined);
    expect(restored.webview.html).toContain('<');
    await restored.webview.receive({ type: 'ready' });
    const init = (restored.webview.posted as HostMessage[])[0];
    expect(init?.type === 'init' && init.context.surface).toBe('cockpit');
    const view = sidebar();
    await view.webview.receive({ type: 'openCockpit' });
    expect(recorded.panels).toHaveLength(0);
    expect(restored.revealed).toBe(1);
  });

  it('ignores malformed messages from the page', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openCockpit', sessionId: 42 });
    await view.webview.receive('ready');
    expect(recorded.panels).toHaveLength(0);
    expect(messages(view)).toEqual([]);
  });

  it('replaces, rather than stacks, a view that says ready twice', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    await view.webview.receive({ type: 'ready' });
    // A tab with a reading of its own, shown for the first time: one more build.
    await view.webview.receive({ type: 'tab', tab: 'usage' });
    const all = messages(view);
    const types = all.map((m) => m.type);
    expect(types.filter((t) => t === 'init')).toHaveLength(2);
    // Stacked clients would each post every build: the same snapshot twice.
    // (How many builds there are varies — the names warm up in the background.)
    const after = all.slice(types.lastIndexOf('init') + 1);
    expect(after.length).toBeGreaterThan(0);
    // Each client gets its own envelope around the SAME snapshot: compare those.
    const sent = after.map((m) => (m.type === 'snapshot' ? m.snapshot : m));
    expect(new Set(sent).size).toBe(sent.length);
  });

  it('reads what each conversation runs only while a view shows the Processes tab (16/11)', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    // Another build, for a tab that reads something else.
    await view.webview.receive({ type: 'tab', tab: 'usage' });
    const init = messages(view)[0];
    // Nobody looks at the processes: no `ps`, however many builds.
    expect(init?.type === 'init' && init.snapshot.processes).toBeUndefined();
    expect(fakeProcs.scans).toBe(0);
    await view.webview.receive({ type: 'tab', tab: 'processes' });
    const last = messages(view).filter((m) => m.type === 'snapshot').at(-1);
    expect(last?.type === 'snapshot' && last.snapshot.processes?.bySession['a']?.map((p) => p.label)).toEqual(['node mcp.js']);
    // Back on another tab: read no more, and gone from what the views are sent.
    const scans = fakeProcs.scans;
    await view.webview.receive({ type: 'tab', tab: 'usage' });
    expect(fakeProcs.scans).toBe(scans);
    const after = messages(view).filter((m) => m.type === 'snapshot').at(-1);
    expect(after?.type === 'snapshot' && after.snapshot.processes).toBeUndefined();
  });

  it('answers a view that asks how the machine is doing — the meters above the processes', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    // Nobody asked: nothing is measured.
    expect(machineReads).toBe(0);
    await view.webview.receive({ type: 'machine' });
    expect(messages(view).filter((m) => m.type === 'machine')).toEqual([{ type: 'machine', machine: READING }]);
  });

  it('measures nothing for a view folded away: its page still asks, unseen', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    view.visible = false;
    await view.webview.receive({ type: 'machine' });
    expect(machineReads).toBe(0);
    expect(messages(view).filter((m) => m.type === 'machine')).toEqual([]);
  });

  it('opens an artifact on claude.ai, and nothing for a slug that is not one', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openArtifact', slug: 'abc-123' });
    await view.webview.receive({ type: 'openArtifact', slug: '../evil' });
    expect(recorded.opened).toEqual(['https://claude.ai/artifact/abc-123']);
  });

  it('stops reading what a sidebar showed once that sidebar is disposed', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    await view.webview.receive({ type: 'tab', tab: 'processes' });
    expect(fakeProcs.scans).toBeGreaterThan(0);
    view.dispose();
    const scans = fakeProcs.scans;
    const posted = messages(view).length;
    await recorded.windowState.fire({ focused: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Nobody shows the Processes tab any more, and the gone view is told nothing.
    expect(fakeProcs.scans).toBe(scans);
    expect(messages(view)).toHaveLength(posted);
  });

  it('rebuilds when the window gains or loses the focus, and says which', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const first = messages(view)[0];
    expect(first?.type === 'init' && first.snapshot.focused).toBe(true);
    window.state.focused = false;
    await recorded.windowState.fire({ focused: false });
    await vi.waitFor(() => {
      const last = messages(view).at(-1);
      expect(last?.type === 'snapshot' && last.snapshot.focused).toBe(false);
    });
  });

  it('rebuilds when the editor’s tab bar setting changes, and not for another setting', async () => {
    recorded.config.set('workbench.editor.showTabs', 'multiple');
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    recorded.config.set('workbench.editor.showTabs', 'none');
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'editor.fontSize' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(messages(view).filter((m) => m.type === 'snapshot')).toEqual([]);
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'workbench.editor.showTabs' });
    await vi.waitFor(() => {
      const last = messages(view).at(-1);
      expect(last?.type === 'snapshot' && last.snapshot.editorTabs).toBe('none');
    });
  });

  it('asks again for the conversation tab in front when the tabs or their groups move', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    expect(recorded.tabsChanged.count).toBe(1);
    expect(recorded.tabGroupsChanged.count).toBe(1);
    const before = messages(view).length;
    await recorded.tabsChanged.fire();
    await vi.waitFor(() => expect(messages(view).length).toBeGreaterThan(before));
    const afterTabs = messages(view).length;
    await recorded.tabGroupsChanged.fire();
    await vi.waitFor(() => expect(messages(view).length).toBeGreaterThan(afterTabs));
  });

  it('counts open conversations in the status bar', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const item = recorded.statusItems[0];
    expect(item?.visible).toBe(true);
    // a running, b waiting, c idle; e is ended and does not count.
    expect(item?.text).toBe('$(question) 1 · $(circle-filled) 1');
    expect(item?.command).toBe(`${SIDEBAR_VIEW}.focus`);
  });

  it('hands a click on a conversation to the engine, which owns what the click writes', async () => {
    start(ExtensionMode.Production);
    const got: unknown[] = [];
    recorded.commands.set('kohVibe.focusSessionById', (id: unknown) => got.push(id));
    const view = sidebar();
    const before = await fingerprint(home);
    await view.webview.receive({ type: 'openSession', sessionId: 'b' });
    await vi.waitFor(() => expect(got).toEqual(['b']), { timeout: 1_000, interval: 10 });
    expect(recorded.panels).toHaveLength(0);
    expect(await fingerprint(home)).toBe(before);
  });

  it('opens the cockpit instead when the engine did not start', async () => {
    machine.engine = async () => {
      throw new Error('no engine');
    };
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openSession', sessionId: 'b' });
    await vi.waitFor(() => expect(recorded.panels).toHaveLength(1), { timeout: 1_000, interval: 10 });
  });

  it('writes to one output channel, under the product’s name, and hands it to the engine it starts', async () => {
    // Two channels of the Output panel for one extension — the views' and the
    // engine's — left whoever looked for a failure to guess which.
    let given: vscode.OutputChannel | undefined;
    machine.engine = async (_context, output) => {
      given = output;
      return fakeEngine();
    };
    start(ExtensionMode.Production);
    await vi.waitFor(() => expect(given).toBeDefined());
    expect(recorded.channels).toEqual(['Koh-Vibe']);
    given?.appendLine('from the engine');
    expect(recorded.output).toContain('from the engine');
  });

  it('hands a closed conversation to the engine to resume, and tells the view', async () => {
    start(ExtensionMode.Production);
    const got: unknown[] = [];
    recorded.commands.set('kohVibe.reopenSession', (e: unknown) => got.push(e));
    const view = sidebar();
    const id = '11111111-1111-4111-8111-111111111111';
    const before = await fingerprint(home);
    await view.webview.receive({ type: 'reopenClosed', sessionId: id });
    await vi.waitFor(() => expect(messages(view).some((m) => m.type === 'reopen')).toBe(true), { timeout: 1_000, interval: 10 });
    expect(got[0]).toMatchObject({ id, cwd: '/w', origin: 'vscode' });
    expect(messages(view).find((m) => m.type === 'reopen')).toEqual({ type: 'reopen', sessionId: id, outcome: 'opening' });
    expect(await fingerprint(home)).toBe(before);
  });

  it('says so when the engine is not there to resume it', async () => {
    machine.engine = async () => {
      throw new Error('no engine');
    };
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'reopenClosed', sessionId: '11111111-1111-4111-8111-111111111111' });
    await vi.waitFor(() => expect(messages(view).find((m) => m.type === 'reopen')).toMatchObject({ outcome: 'unavailable' }), { timeout: 1_000, interval: 10 });
  });

  it('writes a folder through the engine’s stores and answers the view', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'act', req: 7, action: { kind: 'folder.rename', id: 'g1', name: 'Renamed' } });
    await vi.waitFor(() => expect(messages(view).find((m) => m.type === 'acted')).toEqual({ type: 'acted', req: 7, result: { ok: true } }), { timeout: 1_000, interval: 10 });
    expect((await readGroups(join(home, 'groups.json'))).groups.find((g) => g.id === 'g1')?.name).toBe('Renamed');
  });

  it('drops a malformed action without answering or writing', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    const before = await fingerprint(home);
    await view.webview.receive({ type: 'act', req: 1, action: { kind: 'folder.rename', id: 'g1', name: '' } });
    expect(messages(view).some((m) => m.type === 'acted')).toBe(false);
    expect(await fingerprint(home)).toBe(before);
  });

  it('copies a conversation id to the clipboard', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'act', req: 2, action: { kind: 'session.copyId', id: 'b' } });
    await vi.waitFor(() => expect(recorded.clipboard).toEqual(['b']), { timeout: 1_000, interval: 10 });
  });

  it('says what it did in Koh-Vibe’s language, whatever the editor’s', async () => {
    // Its own setting (the views' language), read at each use: the line in
    // the status bar after a copy used to follow the editor's language while
    // the menu that led to it followed Koh-Vibe's.
    const view = (): FakeWebviewView => {
      start(ExtensionMode.Production, join(__dirname, '..', '..'));
      return sidebar();
    };
    globalState.set('kohVibeNext.language', 'fr');
    await view().webview.receive({ type: 'act', req: 2, action: { kind: 'session.copyId', id: 'b' } });
    await vi.waitFor(() => expect(recorded.statusMessages).toEqual(['Koh-Vibe : ID de la conversation copié']), { timeout: 1_000, interval: 10 });

    for (const s of subscriptions) s.dispose();
    recorded.reset();
    globalState.set('kohVibeNext.language', 'en');
    await view().webview.receive({ type: 'act', req: 2, action: { kind: 'session.copyId', id: 'b' } });
    await vi.waitFor(() => expect(recorded.statusMessages).toEqual(['Koh-Vibe: conversation ID copied']), { timeout: 1_000, interval: 10 });
  });

  it('asks claude.ai for nothing when signed out, and says so on a cloud action', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'tab', tab: 'artifacts' });
    await view.webview.receive({ type: 'act', req: 3, action: { kind: 'artifact.pin', slug: 'x', pinned: false } });
    await vi.waitFor(() => expect(messages(view).find((m) => m.type === 'acted')).toEqual({ type: 'acted', req: 3, result: { ok: false, error: 'cloud' } }), { timeout: 1_000, interval: 10 });
  });

  it('runs a right-click item on the row it was opened on, and answers once done', async () => {
    start(ExtensionMode.Production);
    const got: unknown[] = [];
    recorded.commands.set('kohVibe.sleepSession', (n: unknown) => got.push(n));
    const view = sidebar();
    await view.webview.receive({ type: 'menu', req: 7, item: 'session.sleep', context: { webviewSection: 'kvnSession', kvnSessionId: 'b' } });
    expect(got).toEqual([{ kind: 'session', session: { id: 'b' } }]);
    expect(messages(view).find((m) => m.type === 'acted')).toEqual({ type: 'acted', req: 7, result: { ok: true } });
  });

  it('says when Claude Code holds no Koh-Vibe hook', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const first = messages(view)[0];
    expect(first?.type === 'init' && first.snapshot.hooksInstalled).toBe(false);
  });

  it('says when it does, written as the installer writes them', async () => {
    await writeFile(machine.claudeSettings ?? '', JSON.stringify(installHooks({}, '/x/.koh-vibe/bin/koh-vibe-bridge', '/x/.koh-vibe/bin/koh-vibe-rules')));
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const first = messages(view)[0];
    expect(first?.type === 'init' && first.snapshot.hooksInstalled).toBe(true);
  });

  it('shows the editor tab bar and writes it where the editor reads it', async () => {
    recorded.config.set('workbench.editor.showTabs', 'single');
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const init = messages(view)[0];
    expect(init?.type === 'init' && init.snapshot.editorTabs).toBe('single');
    await view.webview.receive({ type: 'act', req: 4, action: { kind: 'setting.editorTabs', mode: 'none' } });
    await vi.waitFor(() => expect(recorded.config.get('workbench.editor.showTabs')).toBe('none'), { timeout: 1_000, interval: 10 });
  });

  it('dresses the code editor in Koh-Vibe colours once picked, follows the tuning, then gives the original back whole (15/11)', async () => {
    const mine = { 'editor.background': '#000000', 'statusBar.background': '#123456', '[Monokai]': { 'editor.background': '#111111' } };
    recorded.config.set('workbench.colorTheme', 'Monokai');
    recorded.config.set('workbench.colorCustomizations', mine);
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const colors = (): Record<string, unknown> => recorded.config.get('workbench.colorCustomizations') as Record<string, unknown>;
    // A tuning alone, before Koh-Vibe's background was picked, leaves the editor as it is.
    const untuned = { current: { hue: 30, saturation: 100, brightness: 100, ground: 'koh' }, slots: [null, null, null, null] };
    await view.webview.receive({ type: 'act', req: 4, action: { kind: 'theme.set', theme: untuned } });
    await vi.waitFor(() => expect(messages(view).some((m) => m.type === 'acted' && m.req === 4)).toBe(true), { timeout: 1_000, interval: 10 });
    expect(colors()).toEqual(mine);
    await view.webview.receive({ type: 'act', req: 5, action: { kind: 'theme.ide', mode: 'adapt' } });
    // Dressed in Koh-Vibe's colours, as tuned: the accent turned by the hue.
    await vi.waitFor(() => expect(colors()['button.background']).toBe(tuneHex(KV_PALETTE.accent, { ...DEFAULT_TUNE, hue: 30 })), { timeout: 1_000, interval: 10 });
    expect(colors()['[Monokai]']).toHaveProperty('editor.background');
    // Picked: the editor now follows the tuning.
    const tuned = { current: { hue: 180, saturation: 100, brightness: 100, ground: 'koh' }, slots: [null, null, null, null] };
    await view.webview.receive({ type: 'act', req: 6, action: { kind: 'theme.set', theme: tuned } });
    await vi.waitFor(() => expect(colors()['button.background']).toBe(tuneHex(KV_PALETTE.accent, { ...DEFAULT_TUNE, hue: 180 })), { timeout: 1_000, interval: 10 });
    await view.webview.receive({ type: 'act', req: 7, action: { kind: 'theme.ide', mode: 'restore' } });
    await vi.waitFor(() => expect(recorded.config.get('workbench.colorCustomizations')).toEqual(mine), { timeout: 1_000, interval: 10 });
  });

  it('starts the views again in the language picked', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const first = messages(view)[0];
    expect(first?.type === 'init' && first.context.languageChoice).toBe('auto');
    view.webview.html = '';
    await view.webview.receive({ type: 'act', req: 5, action: { kind: 'setting.language', choice: 'en' } });
    // Reloaded: the page is served again (with a fresh nonce, so not byte for byte).
    await vi.waitFor(() => expect(view.webview.html).toContain('<!doctype html>'), { timeout: 1_000, interval: 10 });
    await view.webview.receive({ type: 'ready' });
    const again = messages(view).filter((m) => m.type === 'init').at(-1);
    expect(again?.type === 'init' && [again.context.language, again.context.languageChoice]).toEqual(['en', 'en']);
  });

  it('reads the transcripts only while a cockpit is open, and shows what it read to the cockpit alone', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    const init = messages(view)[0];
    expect(init?.type === 'init' && init.snapshot.activity).toBeUndefined();
    await view.webview.receive({ type: 'openCockpit' });
    const panel = recorded.panels[0];
    if (panel === undefined) throw new Error('no cockpit');
    await panel.webview.receive({ type: 'ready' });
    await vi.waitFor(
      () => {
        const last = (panel.webview.posted as HostMessage[]).filter((m) => m.type === 'snapshot' || m.type === 'init').at(-1);
        expect(last?.type === 'snapshot' || last?.type === 'init' ? last.snapshot.activity?.sessions : undefined).toEqual([]);
      },
      { timeout: 2_000, interval: 20 },
    );
    // The sidebar has no use for it: never sent.
    expect(messages(view).some((m) => (m.type === 'snapshot' || m.type === 'init') && 'activity' in m.snapshot)).toBe(false);
  });

  it('does not read the transcripts for a cockpit that is behind another tab, and reads them when it is back in front', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openCockpit' });
    const panel = recorded.panels[0];
    if (panel === undefined) throw new Error('no cockpit');
    await panel.webview.receive({ type: 'ready' });
    const activeIds = (): string[] | undefined => {
      const last = (panel.webview.posted as HostMessage[]).filter((m) => m.type === 'snapshot' || m.type === 'init').at(-1);
      const snap = last?.type === 'snapshot' || last?.type === 'init' ? last.snapshot : undefined;
      return snap?.activity?.sessions.map((s) => s.id);
    };
    await vi.waitFor(() => expect(activeIds()).toEqual([]), { timeout: 2_000, interval: 20 });

    await panel.setVisible(false);
    const dir = join(home, 'no-transcripts', 'proj');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'b.jsonl'), `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: '/work/b', message: { content: 'Fix it' } })}\n`);
    await recorded.windowState.fire({ focused: false });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(activeIds()).toEqual([]);

    await panel.setVisible(true);
    await vi.waitFor(() => expect(activeIds()).toEqual(['b']), { timeout: 2_000, interval: 20 });
  });

  it('opens the cockpit on a conversation\'s sheet, once the cockpit can hear it', async () => {
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openCockpit', sessionId: 'b' });
    const panel = recorded.panels[0];
    if (panel === undefined) throw new Error('no cockpit');
    await panel.webview.receive({ type: 'ready' });
    expect(panel.webview.posted).toContainEqual({ type: 'showSheet', sessionId: 'b' });
    // Already open: told at once.
    await view.webview.receive({ type: 'openCockpit', sessionId: 'a' });
    expect(panel.webview.posted).toContainEqual({ type: 'showSheet', sessionId: 'a' });
  });

  it('names the conversations in the very first list, never their folder for a moment (15/11)', async () => {
    await nameC();
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    expect(titleOfC(messages(view)[0])).toBe('Carnet');
  });

  it('holds the first list until the engine has gone over the transcripts', async () => {
    await nameC();
    let goneOver: () => void = () => undefined;
    const named = new Promise<void>((resolve) => {
      goneOver = resolve;
    });
    machine.engine = async () => fakeEngine({ named });
    start(ExtensionMode.Production);
    const view = sidebar();

    const ready = view.webview.receive({ type: 'ready' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(messages(view)).toEqual([]);

    goneOver();
    await ready;
    expect(titleOfC(messages(view)[0])).toBe('Carnet');
  });

  it('takes the names from what the engine read: no transcript is read a second time', async () => {
    const size = await nameC();
    // Read to its last byte by the engine, under another name than the file
    // holds: the name in the list says whose reading it is.
    const transcripts = new Map<string, TranscriptStats>([['c', { offset: size, input: 0, output: 0, aiTitle: 'Read by the engine', title: 'Read by the engine' }]]);
    machine.engine = async () => fakeEngine({ transcripts });
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    expect(titleOfC(messages(view)[0])).toBe('Read by the engine');
  });

  it('still names the conversations when the engine could not start', async () => {
    await nameC();
    machine.engine = async () => {
      throw new Error('no engine');
    };
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'ready' });
    expect(titleOfC(messages(view)[0])).toBe('Carnet');
  });

  it('builds the sheet of the conversation the cockpit shows, from its transcript', async () => {
    const dir = join(home, 'no-transcripts', 'proj');
    await mkdir(join(dir, 'b', 'subagents'), { recursive: true });
    const at = new Date().toISOString();
    const line = (o: unknown) => `${JSON.stringify(o)}\n`;
    await writeFile(
      join(dir, 'b.jsonl'),
      line({ type: 'user', timestamp: at, cwd: '/work/b', message: { content: 'Fix it' } }) +
        line({ type: 'assistant', timestamp: at, message: { id: 'm1', usage: { input_tokens: 5, output_tokens: 1 }, content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/work/b/src/x.ts' } }] } }),
    );
    await writeFile(join(dir, 'b', 'subagents', 'agent-q1.jsonl'), line({ type: 'user', timestamp: at, message: { content: 'Look around' } }));
    await writeFile(join(dir, 'b', 'subagents', 'agent-q1.meta.json'), JSON.stringify({ description: 'Survey', agentType: 'Explore' }));
    start(ExtensionMode.Production);
    const view = sidebar();
    await view.webview.receive({ type: 'openCockpit' });
    const panel = recorded.panels[0];
    if (panel === undefined) throw new Error('no cockpit');
    await panel.webview.receive({ type: 'ready' });
    await panel.webview.receive({ type: 'sheet', sessionId: 'b' });
    await vi.waitFor(
      () => {
        const last = (panel.webview.posted as HostMessage[]).filter((m) => m.type === 'snapshot').at(-1);
        const sheet = last?.type === 'snapshot' ? last.snapshot.sheet : undefined;
        expect(sheet?.files).toEqual([{ path: 'src/x.ts', writes: 1, lastAt: Date.parse(at) }]);
        expect(sheet?.agents.map((a) => [a.label, a.type])).toEqual([['Survey', 'Explore']]);
        expect(sheet?.lastPrompt?.text).toBe('Fix it');
      },
      { timeout: 3_000, interval: 30 },
    );
  });
});
