import * as vscode from 'vscode';
import { showBusy } from './busy';

/**
 * Where the extension's views live. In the editor's window, as always; or
 * nowhere, when Koh-Vibe 2 runs this extension's engine under its own web
 * views (the switch-over): the spool is drained, the sessions written, the
 * sounds played and every command registered exactly as before, but none of
 * the old tree views is shown.
 *
 * A view that is nowhere is never visible, so whatever the extension does only
 * for an open view — a process scan, a reveal, a call to claude.ai — simply
 * does not happen.
 */
export interface ViewHost {
  createTreeView<T>(viewId: string, options: vscode.TreeViewOptions<T>): vscode.TreeView<T>;
  registerWebviewViewProvider(viewId: string, provider: vscode.WebviewViewProvider): vscode.Disposable;
  /**
   * Runs `task` — a rescan — under the loading indicator of the sessions
   * view: the spinning icon in its title, its progress bar, and the floor
   * that keeps both up long enough to be seen (ui/busy.ts). Where no view
   * shows it there is no indicator at all, and above all no floor: the new
   * views wait for the engine to start before their first list, and waited
   * out a spinner nobody saw.
   */
  busy<R>(task: () => Promise<R>): Promise<R>;
  createStatusBarItem(alignment: vscode.StatusBarAlignment, priority: number): vscode.StatusBarItem;
  /**
   * Where what failed is written: the extension's one channel of the Output
   * panel. Asked for when first needed; the new views hand over their own, so
   * that the engine under them does not open a second one of the same name.
   */
  output(): vscode.OutputChannel;
}

/** The channel's name in the Output panel: the product's. */
export const OUTPUT_CHANNEL = 'Koh-Vibe';

/** One channel, opened the first time it is asked for. */
function ownOutput(): () => vscode.OutputChannel {
  let channel: vscode.OutputChannel | undefined;
  return () => (channel ??= vscode.window.createOutputChannel(OUTPUT_CHANNEL));
}

/**
 * Raised while a rescan runs: the title of the sessions view shows a spinning
 * icon where the Refresh button was (package.json switches the two on this
 * context key).
 */
const RESCANNING = 'kohVibe.rescanning';

export const editorViews: ViewHost = {
  createTreeView: (viewId, options) => vscode.window.createTreeView(viewId, options),
  registerWebviewViewProvider: (viewId, provider) => vscode.window.registerWebviewViewProvider(viewId, provider),
  busy: (task) =>
    showBusy(task, {
      setBusy: (on) => vscode.commands.executeCommand('setContext', RESCANNING, on),
      progress: (run) => vscode.window.withProgress({ location: { viewId: 'kohVibe.sessions' } }, run),
    }),
  createStatusBarItem: (alignment, priority) => vscode.window.createStatusBarItem(alignment, priority),
  output: ownOutput(),
};

/** A tree view that is never shown: its events never fire, a reveal does nothing. */
function hiddenTreeView<T>(): vscode.TreeView<T> {
  const never = <E>(): vscode.EventEmitter<E> => new vscode.EventEmitter<E>();
  const emitters = {
    expand: never<vscode.TreeViewExpansionEvent<T>>(),
    collapse: never<vscode.TreeViewExpansionEvent<T>>(),
    selection: never<vscode.TreeViewSelectionChangeEvent<T>>(),
    checkbox: never<vscode.TreeCheckboxChangeEvent<T>>(),
    visibility: never<vscode.TreeViewVisibilityChangeEvent>(),
  };
  return {
    onDidExpandElement: emitters.expand.event,
    onDidCollapseElement: emitters.collapse.event,
    selection: [],
    onDidChangeSelection: emitters.selection.event,
    onDidChangeCheckboxState: emitters.checkbox.event,
    visible: false,
    onDidChangeVisibility: emitters.visibility.event,
    message: undefined,
    title: undefined,
    description: undefined,
    badge: undefined,
    reveal: () => Promise.resolve(),
    dispose: () => {
      for (const e of Object.values(emitters)) e.dispose();
    },
  };
}

/** A status bar item that is never shown: Koh-Vibe 2 has its own. */
function hiddenStatusBarItem(alignment: vscode.StatusBarAlignment, priority: number): vscode.StatusBarItem {
  return {
    id: 'kohVibe.hidden',
    alignment,
    priority,
    name: undefined,
    text: '',
    tooltip: undefined,
    color: undefined,
    backgroundColor: undefined,
    command: undefined,
    accessibilityInformation: undefined,
    show: () => undefined,
    hide: () => undefined,
    dispose: () => undefined,
  };
}

export const noViews: ViewHost = {
  createTreeView: () => hiddenTreeView(),
  registerWebviewViewProvider: () => ({ dispose: () => undefined }),
  busy: (task) => task(),
  createStatusBarItem: (alignment, priority) => hiddenStatusBarItem(alignment, priority),
  output: ownOutput(),
};
