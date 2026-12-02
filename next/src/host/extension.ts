import * as vscode from 'vscode';
import { realEngine, startEngine, type StartEngine } from './engine';
import { ActiveTab } from './active-tab';
import { artifactProjectsFile, claudeHome, claudeSessionsDir, claudeSettingsFile, kohVibeHome } from '../../../src/paths';
import { parseViewMessage, type HostMessage, type ReopenOutcome, type SidebarTab, type Surface, type ViewContext } from '../shared/protocol';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { Action, ActionResult } from '../shared/actions';
import { artifactOpener } from './artifact-open';
import { runMenu } from './menus';
import { hostActions, editorConfig } from './host-actions';
import { Preferences } from './preferences';
import { killAll } from '../../../src/process/kill';
import { hostSay } from './say';
import { applyMoves, readTidyRules, runClaude, tidyRulesFile, tidyRunner } from './tidy';
import { cloudActions } from './cloud';
import { readCredentials, type CloudDeps } from '../../../src/cloud/account';
import { logged } from '../../../src/cloud/log';
import { send } from '../../../src/cloud/request';
import { Hub } from './hub';
import { COCKPIT_PANEL, SIDEBAR_VIEW } from './ids';
import { systemProcessDeps, type ProcessDeps } from './processes';
import { readArtifactViews } from './snapshot';
import { SnapshotSource } from './snapshot-source';
import { ViewState } from './view-state';
import { createStatusBar } from './status-bar';
import { watchHome, type Disposable } from './watch';
import { builtHtml, devHtml, makeNonce } from './webview-html';
import { isRecord } from '../../../src/lib/json';
import { OUTPUT_CHANNEL } from '../../../src/ui/view-host';

export { COCKPIT_PANEL, SIDEBAR_VIEW };
const DEFAULT_DEV_URL = 'http://localhost:5199';

/**
 * Where the view's code comes from. Only a development host (F5) uses Vite:
 * an installed build must never depend on a local server being up.
 */
function viewSource(context: vscode.ExtensionContext, env: NodeJS.ProcessEnv = process.env): 'dev' | 'built' {
  if (context.extensionMode !== vscode.ExtensionMode.Development) return 'built';
  return env['KOH_VIBE_NEXT_BUILT'] === '1' ? 'built' : 'dev';
}

function devUrl(env: NodeJS.ProcessEnv = process.env): string {
  const v = env['KOH_VIBE_NEXT_DEV_URL'];
  return v !== undefined && v.length > 0 ? v.replace(/\/$/, '') : DEFAULT_DEV_URL;
}

/** `packageJSON` is typed `any` by VSCode: read it as `unknown`. */
function versionOf(pkg: unknown): string {
  const v = isRecord(pkg) ? pkg['version'] : undefined;
  return typeof v === 'string' ? v : '';
}

function viewRoot(context: vscode.ExtensionContext): vscode.Uri {
  return vscode.Uri.joinPath(context.extensionUri, 'dist', 'view');
}

function renderHtml(webview: vscode.Webview, context: vscode.ExtensionContext): string {
  const base = { cspSource: webview.cspSource, nonce: makeNonce() };
  if (viewSource(context) === 'dev') return devHtml({ ...base, kind: 'dev', devUrl: devUrl() });
  const assets = vscode.Uri.joinPath(viewRoot(context), 'assets');
  return builtHtml({
    ...base,
    kind: 'built',
    scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(assets, 'main.js')).toString(),
    styleUri: webview.asWebviewUri(vscode.Uri.joinPath(assets, 'main.css')).toString(),
  });
}

function webviewOptions(context: vscode.ExtensionContext): vscode.WebviewOptions {
  return { enableScripts: true, localResourceRoots: [viewRoot(context)] };
}

/** What a view's messages can ask of the extension, beyond the hub. */
interface ViewActions {
  openCockpit(sessionId?: string): void;
  openSession(sessionId: string): void;
  reopenClosed(sessionId: string): Promise<ReopenOutcome>;
  /** The cockpit's sheet: which conversation it shows, `null` for none. */
  sheet(sessionId: string | null): void;
  /** Once the view has its first message: the cockpit is told which sheet to open, if one waits. */
  ready(post: (m: HostMessage) => void): void;
  act(action: Action): Promise<ActionResult>;
  /** Settled once what only that tab shows has been read, when it had to be. */
  showTab(tab: SidebarTab | undefined): Promise<void>;
  openArtifact(slug: string): void;
  /** A right-click item, on the row it was opened on (menus.ts). */
  menu(item: string, context: Record<string, unknown>): Promise<void>;
}

/** How often the routines are read again while one runs and their tab shows. */
const RUN_POLL_MS = 30_000;

/** One per activation: see ViewContext.launch. */
const launch = randomUUID();

/**
 * Wires one web view to the hub: HTML, then a client once the page says it
 * is ready — never before, since a message posted to a page that has not
 * loaded its script yet is lost.
 */
function connect(
  webview: vscode.Webview,
  surface: Surface,
  context: vscode.ExtensionContext,
  prefs: Preferences,
  hub: Hub,
  actions: ViewActions,
): Disposable {
  webview.options = webviewOptions(context);
  webview.html = renderHtml(webview, context);
  // Read at every start of the view: a reload after a change of language must see the new one.
  const viewContext = (): ViewContext => {
    return {
      surface,
      language: prefs.language(),
      languageChoice: prefs.languageChoice(),
      version: versionOf(context.extension.packageJSON as unknown),
      launch,
    };
  };
  let client: Disposable | undefined;
  const sub = webview.onDidReceiveMessage(async (raw: unknown) => {
    const msg = parseViewMessage(raw);
    if (msg === undefined) return;
    switch (msg.type) {
      case 'ready':
        // A reload of the page (Vite full reload, "Reload the view") says
        // ready again: replace its client rather than stacking a second.
        client?.dispose();
        client = await hub.attach({ context: viewContext(), post: (m) => void webview.postMessage(m) });
        actions.ready((m) => void webview.postMessage(m));
        return;
      case 'sheet':
        actions.sheet(msg.sessionId);
        return;
      case 'openCockpit':
        actions.openCockpit(msg.sessionId);
        return;
      case 'tab':
        await actions.showTab(msg.tab);
        return;
      case 'openSession':
        actions.openSession(msg.sessionId);
        return;
      case 'reopenClosed': {
        // Told back to this view only: the spinner is on its row.
        const reply: HostMessage = { type: 'reopen', sessionId: msg.sessionId, outcome: await actions.reopenClosed(msg.sessionId) };
        void webview.postMessage(reply);
        return;
      }
      case 'act': {
        const reply: HostMessage = { type: 'acted', req: msg.req, result: await actions.act(msg.action) };
        void webview.postMessage(reply);
        return;
      }
      case 'openArtifact':
        actions.openArtifact(msg.slug);
        return;
      case 'menu': {
        await actions.menu(msg.item, msg.context);
        const reply: HostMessage = { type: 'acted', req: msg.req, result: { ok: true } };
        void webview.postMessage(reply);
        return;
      }
    }
  });
  return {
    dispose(): void {
      void actions.showTab(undefined);
      client?.dispose();
      sub.dispose();
    },
  };
}

/** Overridable by tests, which must not read the machine's process table. */
export const processDeps: { current: ProcessDeps | undefined } = { current: undefined };
/** Overridable by tests, which must neither read the keychain nor call claude.ai. */
export const cloudDeps: { current: CloudDeps | undefined } = { current: undefined };
/** Overridable by tests, which must not read the machine's own Claude Code settings. */
export const claudeSettings: { current: string | undefined } = { current: undefined };

/** Overridable by tests, which must not run the whole engine in a stubbed editor. */
export const engineDeps: { current: StartEngine } = { current: realEngine };
/** Overridable by tests, which must not read the machine's transcripts. */
export const transcriptsRoot: { current: string | undefined } = { current: undefined };

/** Tab changes, and group changes — the tab in front changes with the group in front. */
function watchActiveTab(changed: () => void): vscode.Disposable[] {
  const { tabGroups } = vscode.window;
  return [tabGroups.onDidChangeTabs(changed), tabGroups.onDidChangeTabGroups(changed)];
}

export function activate(context: vscode.ExtensionContext): void {
  const home = kohVibeHome();
  const prefs = new Preferences(context.globalState, () => vscode.env.language);
  const t = hostSay(() => prefs.language(), context.extensionPath);
  // One channel for the whole extension: what the views write and what the
  // engine writes read in the same place, under the product's name.
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL);
  // The engine runs here, without its views (engine.ts); kept for what only it knows.
  const engineStarted = startEngine(context, (c) => engineDeps.current(c, output), (line) => output.appendLine(`${new Date().toISOString()} ${line}`));
  const procs = processDeps.current ?? systemProcessDeps(claudeSessionsDir(claudeHome()));
  const rulesFile = tidyRulesFile(home);
  void prefs.moveOldTidyRules(rulesFile, (line) => output.appendLine(line));
  // claude.ai, as the engine calls it: a failed call is written to the output channel
  // (the engine's cloud/log.ts) — never the token, never the body.
  const cloud = cloudActions(home, cloudDeps.current ?? { send: logged(send, (line) => output.appendLine(line)), credentials: () => readCredentials() });
  const view = new ViewState();
  // The engine's commands exist once it has started, and only if it did.
  const engineRuns = async (): Promise<boolean> => (await engineStarted) !== undefined;
  const transcripts = transcriptsRoot.current ?? join(claudeHome(), 'projects');
  // Where artifacts open (artifact-open.ts): the browser, or the editor's integrated browser.
  const artifacts = artifactOpener({
    kept: () => prefs.artifactOpen(),
    commands: () => vscode.commands.getCommands(true),
    run: (command, arg) => vscode.commands.executeCommand(command, arg),
    openExternal: (url) => void vscode.env.openExternal(vscode.Uri.parse(url)),
    sayNoBrowser: () => void vscode.window.showInformationMessage(t('Koh-Vibe: {0} has no integrated browser — the artifact opens in your browser.', vscode.env.appName)),
  });
  // The conversation tab in front (active-tab.ts), through the editor's memento
  // in this workspace's storage — the same database the engine reads.
  const activeTab = new ActiveTab(context.storageUri === undefined ? undefined : join(dirname(context.storageUri.fsPath), 'state.vscdb'));
  const source: SnapshotSource = new SnapshotSource({
    home,
    prefs,
    view,
    cloud,
    artifacts,
    engine: engineStarted,
    processes: procs,
    transcriptsDir: transcripts,
    rulesFile,
    claudeSettingsFile: () => claudeSettings.current ?? claudeSettingsFile(),
    activeTab,
    editor: { name: vscode.env.appName, showTabs: () => editorConfig().get('showTabs'), focused: () => vscode.window.state.focused },
    refresh: () => hub.refresh(),
  });
  const hub: Hub = new Hub({
    build: () => source.build(),
    watch: (onChange) => watchHome(home, onChange),
    log: (m) => output.appendLine(m),
  });
  const statusBar = createStatusBar(t);
  context.subscriptions.push(
    output,
    hub,
    statusBar,
    hub.subscribe((snap) => statusBar.update(snap)),
    // The tab bar changed from the editor's own settings: the settings panel follows.
    // Another tab in front: the list marks its conversation.
    ...watchActiveTab(() => {
      activeTab.forget();
      void hub.refresh();
    }),
    // The window gaining or losing the focus — another window took a conversation forward.
    vscode.window.onDidChangeWindowState(() => void hub.refresh()),
    // A routine running (15/11): its list is read again every 30 s while its
    // tab shows, so the run's end shows soon after it happens. The cache file
    // it writes is what rebuilds the views.
    (() => {
      const poll = setInterval(() => {
        const running = hub.current?.routines?.items.some((r) => r.runningSince !== undefined) === true;
        if (running && view.showing('routines')) void cloud.refresh('routines', true);
      }, RUN_POLL_MS);
      return { dispose: () => clearInterval(poll) };
    })(),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('workbench.editor.showTabs')) void hub.refresh();
    }),
  );

  // The tidying agent (tidy.ts), on the list claude.ai has just given.
  const tidy = tidyRunner({
    refreshArtifacts: () => cloud.refresh('artifacts', true),
    artifacts: () => readArtifactViews(home),
    rules: () => readTidyRules(rulesFile),
    ask: (prompt) => runClaude(prompt, (line) => output.appendLine(`${new Date().toISOString()} ${line}`)),
    apply: (moves) => applyMoves(artifactProjectsFile(home), moves),
    changed: () => void hub.refresh(),
  });

  const { act, focus, reopen, menuDeps } = hostActions({
    home,
    prefs,
    t,
    cloud,
    processes: procs,
    kill: (targets) => killAll(targets),
    engineRuns,
    artifacts,
    tidy,
    hub,
    openCockpit: (sessionId) => openCockpit(sessionId),
    reloadViews: () => {
      for (const v of views) v.reload();
    },
  });

  /** One tab tracker per view. */
  const tabTracker = (surface: Surface): ViewActions => {
    const key = {};
    return {
      act,
      openCockpit: (sessionId) => openCockpit(sessionId),
      sheet(sessionId) {
        view.sheetFor = sessionId ?? undefined;
        void hub.refresh();
      },
      ready(post) {
        if (surface !== 'cockpit' || view.pendingSheet === undefined) return;
        post({ type: 'showSheet', sessionId: view.pendingSheet });
        view.pendingSheet = undefined;
      },
      openSession: focus,
      reopenClosed: reopen,
      openArtifact: (slug) => void artifacts.open(slug),
      menu: (item, ctx) => runMenu(item, ctx, menuDeps),
      async showTab(tab) {
        const shown = tab !== undefined && view.showing(tab);
        view.show(key, tab);
        // A cloud tab just shown: its list may be stale; refresh(false) asks
        // claude.ai only if the shared cache is older than five minutes.
        if (tab === 'artifacts' || tab === 'routines') void cloud.refresh(tab, false);
        // A tab no view showed yet, with a reading of its own: the processes,
        // the conversations' spending (spend.ts) — read now, not at the next build.
        if ((tab === 'usage' || tab === 'processes') && !shown) await hub.refresh();
      },
    };
  };

  const views: { webview: vscode.Webview; reload(): void }[] = [];
  let cockpit: vscode.WebviewPanel | undefined;

  /** Opens the cockpit — on a conversation's sheet when `sessionId` says which. */
  function openCockpit(sessionId?: string): void {
    if (cockpit !== undefined) {
      cockpit.reveal();
      if (sessionId !== undefined) void cockpit.webview.postMessage({ type: 'showSheet', sessionId } satisfies HostMessage);
      return;
    }
    view.pendingSheet = sessionId;
    adoptCockpit(
      vscode.window.createWebviewPanel(COCKPIT_PANEL, 'Koh-Vibe', vscode.ViewColumn.Active, {
        ...webviewOptions(context),
        retainContextWhenHidden: true,
      }),
    );
  }

  /**
   * A cockpit tab, new or restored: VSCode reopens the one left open, in its
   * place, when the editor reloads (the serializer below), and this wires it
   * up exactly as a new one.
   */
  function adoptCockpit(panel: vscode.WebviewPanel): void {
    cockpit?.dispose();
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'resources', 'logo-mono.svg');
    const link = connect(panel.webview, 'cockpit', context, prefs, hub, tabTracker('cockpit'));
    const entry = { webview: panel.webview, reload: () => (panel.webview.html = renderHtml(panel.webview, context)) };
    views.push(entry);
    cockpit = panel;
    view.cockpitOpen = true;
    // The cockpit needs the activity the sidebar never asks for: build it now.
    void hub.refresh();
    panel.onDidDispose(() => {
      link.dispose();
      views.splice(views.indexOf(entry), 1);
      // Only if it is still the one: a restored tab may have replaced it.
      if (cockpit !== panel) return;
      cockpit = undefined;
      view.closeCockpit();
    });
  }

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SIDEBAR_VIEW, {
      resolveWebviewView(view: vscode.WebviewView): void {
        const link = connect(view.webview, 'sidebar', context, prefs, hub, tabTracker('sidebar'));
        const entry = { webview: view.webview, reload: () => (view.webview.html = renderHtml(view.webview, context)) };
        views.push(entry);
        view.onDidDispose(() => {
          link.dispose();
          views.splice(views.indexOf(entry), 1);
        });
      },
    }, {
      // Kept alive while another view container is shown, as the cockpit is:
      // destroyed on the way out and rebuilt on the way back, it came back
      // blank (16/11). It also comes back at once, scrolled where it was.
      webviewOptions: { retainContextWhenHidden: true },
    }),
    // The cockpit left open is put back where it was when the editor reloads.
    vscode.window.registerWebviewPanelSerializer(COCKPIT_PANEL, {
      deserializeWebviewPanel: async (panel: vscode.WebviewPanel) => adoptCockpit(panel),
    }),
    // Wrapped: a command handler receives whatever its caller passes, and only a string names a sheet.
    vscode.commands.registerCommand('kohVibeNext.openCockpit', () => openCockpit()),
    vscode.commands.registerCommand('kohVibeNext.reload', () => {
      for (const v of views) v.reload();
    }),
  );
}

export function deactivate(): void {
  // Everything hangs off context.subscriptions.
}
