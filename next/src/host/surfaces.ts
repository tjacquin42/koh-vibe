/**
 * The views the extension shows — the sidebar, and the cockpit tab — and what
 * is needed to have them: the page each starts from, the hub client each
 * becomes once its page says it is ready, the cockpit's life (opened, found
 * again after a reload of the editor, closed) and the commands that reach it.
 */
import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { isRecord } from '../../../src/lib/json';
import type { Action, ActionResult } from '../shared/actions';
import { parseViewMessage, type HostMessage, type MachineView, type ReopenOutcome, type SidebarTab, type Surface, type ViewContext } from '../shared/protocol';
import type { Hub } from './hub';
import { COCKPIT_PANEL, SIDEBAR_VIEW } from './ids';
import type { Preferences } from './preferences';
import { SHORTCUT_COMMAND, SIDEBAR_FOCUS_KEY, parseShortcut } from './shortcuts';
import type { ViewState } from './view-state';
import type { Disposable } from './watch';
import { builtHtml, devHtml, makeNonce } from './webview-html';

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
export interface ViewActions {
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
  /** How the machine is doing now, for the meters above the processes (machine.ts). */
  machine(): Promise<MachineView>;
}

/** One per activation: see ViewContext.launch. */
const launch = randomUUID();

/** Tells the editor whether the sidebar's page has the focus: its Cmd keys wait on it (package.json). */
function sidebarFocused(focused: boolean): void {
  void vscode.commands.executeCommand('setContext', SIDEBAR_FOCUS_KEY, focused);
}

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
  /** Whether the view shows: one folded away keeps its page, which goes on asking. */
  visible: () => boolean,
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
      case 'focus':
        if (surface === 'sidebar') sidebarFocused(msg.focused);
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
      case 'machine': {
        // Nothing is measured for a page nobody sees.
        if (!visible()) return;
        const reply: HostMessage = { type: 'machine', machine: await actions.machine() };
        void webview.postMessage(reply);
        return;
      }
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
      // A page gone has no focus to keep: its keys must not outlive it.
      if (surface === 'sidebar') sidebarFocused(false);
      void actions.showTab(undefined);
      client?.dispose();
      sub.dispose();
    },
  };
}

interface SurfacesDeps {
  context: vscode.ExtensionContext;
  prefs: Preferences;
  hub: Hub;
  view: ViewState;
  /** What a view of that surface may ask of the extension. */
  actions(surface: Surface): ViewActions;
}

export class Surfaces {
  /** One per open view: how to start its page again. */
  private readonly reloaders: (() => void)[] = [];
  private cockpit: vscode.WebviewPanel | undefined;
  /** The sidebar's view while it is drawn: where its keyboard shortcuts are sent. */
  private sidebar: vscode.WebviewView | undefined;

  constructor(private readonly deps: SurfacesDeps) {}

  /** The sidebar's provider, the cockpit's serializer, and the commands that reach the views — the keyboard shortcuts' among them. */
  register(): vscode.Disposable[] {
    const { context, prefs, hub } = this.deps;
    return [
      vscode.window.registerWebviewViewProvider(
        SIDEBAR_VIEW,
        {
          resolveWebviewView: (view: vscode.WebviewView): void => {
            const link = connect(view.webview, 'sidebar', context, prefs, hub, this.deps.actions('sidebar'), () => view.visible);
            this.sidebar = view;
            const reload = (): string => (view.webview.html = renderHtml(view.webview, context));
            this.reloaders.push(reload);
            view.onDidDispose(() => {
              link.dispose();
              this.forget(reload);
              if (this.sidebar === view) this.sidebar = undefined;
            });
          },
        },
        {
          // Kept alive while another view container is shown, as the cockpit is:
          // destroyed on the way out and rebuilt on the way back, it came back
          // blank (16/11). It also comes back at once, scrolled where it was.
          webviewOptions: { retainContextWhenHidden: true },
        },
      ),
      // The cockpit left open is put back where it was when the editor reloads.
      vscode.window.registerWebviewPanelSerializer(COCKPIT_PANEL, {
        deserializeWebviewPanel: async (panel: vscode.WebviewPanel) => this.adoptCockpit(panel),
      }),
      // Wrapped: a command handler receives whatever its caller passes, and only a string names a sheet.
      vscode.commands.registerCommand('kohVibeNext.openCockpit', () => this.openCockpit()),
      vscode.commands.registerCommand('kohVibeNext.reload', () => this.reload()),
      // A keyboard shortcut (package.json keybindings): the key goes to the view that has the focus, which runs it.
      vscode.commands.registerCommand(SHORTCUT_COMMAND, (arg: unknown) => {
        const shortcut = parseShortcut(arg);
        if (shortcut === undefined) return;
        const webview = shortcut.surface === 'sidebar' ? this.sidebar?.webview : this.cockpit?.webview;
        void webview?.postMessage({ type: 'shortcut', key: shortcut.key } satisfies HostMessage);
      }),
    ];
  }

  /** Every open view starts its page again. */
  reload(): void {
    for (const r of this.reloaders) r();
  }

  /** Opens the cockpit — on a conversation's sheet when `sessionId` says which. */
  openCockpit(sessionId?: string): void {
    if (this.cockpit !== undefined) {
      this.cockpit.reveal();
      if (sessionId !== undefined) void this.cockpit.webview.postMessage({ type: 'showSheet', sessionId } satisfies HostMessage);
      return;
    }
    this.deps.view.pendingSheet = sessionId;
    this.adoptCockpit(
      vscode.window.createWebviewPanel(COCKPIT_PANEL, 'Koh-Vibe', vscode.ViewColumn.Active, {
        ...webviewOptions(this.deps.context),
        retainContextWhenHidden: true,
      }),
    );
  }

  /**
   * A cockpit tab, new or restored: VSCode reopens the one left open, in its
   * place, when the editor reloads (the serializer), and this wires it up
   * exactly as a new one.
   */
  private adoptCockpit(panel: vscode.WebviewPanel): void {
    const { context, prefs, hub, view } = this.deps;
    this.cockpit?.dispose();
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'resources', 'logo-mono.svg');
    const link = connect(panel.webview, 'cockpit', context, prefs, hub, this.deps.actions('cockpit'), () => panel.visible);
    const reload = (): string => (panel.webview.html = renderHtml(panel.webview, context));
    this.reloaders.push(reload);
    this.cockpit = panel;
    view.cockpitOpen = true;
    view.cockpitHidden = !panel.visible;
    // The cockpit needs the activity the sidebar never asks for: build it now.
    void hub.refresh();
    // Seen again: what was not read while it was hidden is read now.
    const shown = panel.onDidChangeViewState(() => {
      if (this.cockpit !== panel) return;
      view.cockpitHidden = !panel.visible;
      if (panel.visible) void hub.refresh();
    });
    panel.onDidDispose(() => {
      shown.dispose();
      link.dispose();
      this.forget(reload);
      // Only if it is still the one: a restored tab may have replaced it.
      if (this.cockpit !== panel) return;
      this.cockpit = undefined;
      view.closeCockpit();
    });
  }

  private forget(reload: () => void): void {
    const at = this.reloaders.indexOf(reload);
    // `splice(-1, 1)` would drop the LAST view's instead of none.
    if (at >= 0) this.reloaders.splice(at, 1);
  }
}
