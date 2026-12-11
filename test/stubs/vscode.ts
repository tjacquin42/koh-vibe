// Minimal stub of the `vscode` API, used only in tests (vitest alias, see
// vitest.config.ts: `vscode` resolves to this file rather than to the real
// module, which only exists inside the extension host).
//
// Covers exactly what `FocusBroker` and `SessionsTree` need to be tested
// without launching VSCode — to be extended as a real need arises, never
// ahead of one. `getTreeItem` (which builds `TreeItem`, `ThemeIcon`,
// `ThemeColor`) is not exercised by the current tests; these classes are
// still provided, minimal, so that the module importing them stays loadable.

export class EventEmitter<T> {
  private listeners: Array<(e: T) => void> = [];

  event = (listener: (e: T) => void): { dispose: () => void } => {
    this.listeners.push(listener);
    return {
      dispose: (): void => {
        this.listeners = this.listeners.filter((l) => l !== listener);
      },
    };
  };

  fire(e: T): void {
    for (const listener of this.listeners) listener(e);
  }

  dispose(): void {
    this.listeners = [];
  }
}

export enum TreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2,
}

/**
 * Faithful enough for what the view does with it: `Uri.from` keeps the
 * fields and `toString` recomposes them. The stub does not try to reproduce
 * VSCode's full encoding — the tests target what the tree SETS, and reading
 * the URI back is proven separately, on a pure function (ui/decorations.ts).
 */
export class Uri {
  private constructor(
    public readonly scheme: string,
    public readonly authority: string,
    public readonly path: string,
    public readonly query: string,
  ) {}

  static from(parts: { scheme: string; authority?: string; path?: string; query?: string }): Uri {
    return new Uri(parts.scheme, parts.authority ?? '', parts.path ?? '', parts.query ?? '');
  }

  /** What SessionsTree calls for its status badges. */
  static file(path: string): Uri {
    return new Uri('file', '', path, '');
  }

  /** A link to open outside: kept as it was written, which is what a test compares. */
  static parse(value: string): Uri {
    const url = new URL(value);
    const uri = new Uri(url.protocol.replace(/:$/, ''), url.host, url.pathname, url.search.replace(/^\?/, ''));
    uri.written = value;
    return uri;
  }

  private written: string | undefined;

  get fsPath(): string {
    return this.path;
  }

  toString(): string {
    return this.written ?? `${this.scheme}://${this.authority}${this.path}?${this.query}`;
  }
}

export class ThemeColor {
  constructor(public readonly id: string) {}
}

export class ThemeIcon {
  constructor(
    public readonly id: string,
    public readonly color?: ThemeColor,
  ) {}
}

export enum TreeItemCheckboxState {
  Unchecked = 0,
  Checked = 1,
}

export interface TreeItemCommand {
  command: string;
  title: string;
  arguments?: unknown[];
}

export class TreeItem {
  description?: string;
  tooltip?: string;
  contextValue?: string;
  accessibilityInformation?: { label: string };
  iconPath?: unknown;
  command?: TreeItemCommand;
  checkboxState?: TreeItemCheckboxState;

  constructor(
    public readonly label: string,
    public readonly collapsibleState?: TreeItemCollapsibleState,
  ) {}
}

/**
 * Translation, stubbed to the identity.
 *
 * `vscode.l10n.t` returns the source string whenever the running editor has no
 * bundle for its language — which is exactly what happens in English, the
 * language the sources are written in. Tests therefore assert the English
 * strings, and they assert them through the same call the extension makes.
 */
/**
 * The editor's DISPLAY language, which is what date and time formats follow.
 * English here, like `l10n` above: the tests assert the English rendering
 * through the same call the extension makes.
 */
/** Everything written to the clipboard so far, newest last. */
export const clipboardWrites: string[] = [];

/** Every link handed to the system to open, newest last. */
export const openedUrls: string[] = [];

export const env = {
  language: 'en',
  clipboard: {
    writeText: async (text: string): Promise<void> => {
      clipboardWrites.push(text);
    },
  },
  openExternal: async (uri: Uri): Promise<boolean> => {
    openedUrls.push(uri.toString());
    return true;
  },
};

export const l10n = {
  t(message: string, ...args: Array<string | number>): string {
    return message.replace(/\{(\d+)\}/g, (whole, index: string) => {
      const value = args[Number(index)];
      return value === undefined ? whole : String(value);
    });
  },
};

export interface StubTerminal {
  sendText: (text: string) => void;
  show: () => void;
}

/**
 * A webview tab's input, as the real API exposes it. Only `viewType` matters
 * here: a Claude Code panel is created as `claudeVSCodePanel`, and VSCode
 * prefixes it (`mainThreadWebview-claudeVSCodePanel`), hence the substring
 * test rather than an equality — the same test the Claude Code bundle uses on
 * its own tabs.
 */
export class TabInputWebview {
  constructor(public readonly viewType: string) {}
}

export interface StubTab {
  /** `unknown` like `DataTransferItem.value`: whoever reads it must narrow it. */
  input: unknown;
}

export interface StubTabGroup {
  tabs: StubTab[];
  activeTab: StubTab | undefined;
}

export const tabChange = new EventEmitter<void>();
// Distinct from `tabChange`: the real API fires this one when the set of
// GROUPS itself changes (a split closing, say), never for a tab switch
// within one group — extension.ts listens on both separately.
export const tabGroupChange = new EventEmitter<void>();

export const stubTabGroups: {
  all: StubTabGroup[];
  activeTabGroup: StubTabGroup;
  onDidChangeTabs: (listener: () => void) => { dispose: () => void };
  onDidChangeTabGroups: (listener: () => void) => { dispose: () => void };
  close: (tab: StubTab) => Promise<boolean>;
} = {
  all: [],
  activeTabGroup: { tabs: [], activeTab: undefined },
  onDidChangeTabs: (listener) => tabChange.event(listener),
  onDidChangeTabGroups: (listener) => tabGroupChange.event(listener),
  close: async (): Promise<boolean> => true,
};

export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

/** What `StatusSummary` sets on its item, kept so a test can read it back. */
export interface StubStatusBarItem {
  command?: string;
  name?: string;
  text?: string;
  tooltip?: string;
  backgroundColor?: ThemeColor;
  visible: boolean;
  show: () => void;
  hide: () => void;
  dispose: () => void;
}

/** Every status bar item created so far, newest last. */
export const statusBarItems: StubStatusBarItem[] = [];

/**
 * A `TreeView` faithful enough for `extension.ts`'s own use of it:
 * `description`, `visible`, `reveal`, and the two events it reads
 * (`onDidChangeVisibility`, `onDidChangeCheckboxState`). Nothing here reads
 * `treeDataProvider`/`dragAndDropController` back — they are kept only so a
 * test can tell which view a given `StubTreeView` stands for.
 */
export class StubTreeView<T> {
  description?: string;
  visible = false;
  private readonly visibilityEmitter = new EventEmitter<{ visible: boolean }>();
  private readonly checkboxEmitter = new EventEmitter<{ items: Array<[T, TreeItemCheckboxState]> }>();
  onDidChangeVisibility = this.visibilityEmitter.event;
  onDidChangeCheckboxState = this.checkboxEmitter.event;

  constructor(
    public readonly viewId: string,
    public readonly treeDataProvider?: unknown,
    public readonly dragAndDropController?: unknown,
  ) {}

  async reveal(_node: T, _options?: { select?: boolean; focus?: boolean }): Promise<void> {
    // Nothing to position against without a real tree widget: the view's own
    // `nodeFor`/render logic is tested directly, never through this call.
  }

  /** Test-only: flips `visible` and fires the event, as the panel opening or closing would. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.visibilityEmitter.fire({ visible });
  }

  /** Test-only: the checkbox row of `kohVibe.settings` ticking a toggle. */
  setCheckboxState(items: Array<[T, TreeItemCheckboxState]>): void {
    this.checkboxEmitter.fire({ items });
  }

  dispose(): void {
    this.visibilityEmitter.dispose();
    this.checkboxEmitter.dispose();
  }
}

/** Every tree view created so far, newest last — so a test can find the one it wants by `viewId`. */
export const treeViews: Array<StubTreeView<unknown>> = [];

/** Every webview view provider registered so far, newest last. */
export const webviewViewProviders: Array<{ viewId: string; provider: unknown }> = [];

export interface StubCommand {
  command: string;
  callback: (...args: unknown[]) => unknown;
}

/** Every command registered so far, newest last. */
export const registeredCommands: StubCommand[] = [];

export const ProgressLocation = { SourceControl: 1, Window: 10, Notification: 15 };

/**
 * What a quick pick answers. Escape (`undefined`) by default, so a test that
 * does not care never picks anything by accident; a test that does sets
 * `choose`, and puts it back afterwards.
 */
export const quickPick: { choose: (items: readonly unknown[]) => unknown } = { choose: () => undefined };

/**
 * A quick pick built by hand (`createQuickPick`), driven by the test as the
 * user would drive it: the entry under the cursor moves, then one is taken —
 * or the list is closed without choosing.
 */
export class StubQuickPick {
  items: Array<{ label: string }> = [];
  activeItems: Array<{ label: string }> = [];
  selectedItems: Array<{ label: string }> = [];
  placeholder: string | undefined;
  shown = false;
  private readonly active = new EventEmitter<Array<{ label: string }>>();
  private readonly accepted = new EventEmitter<void>();
  private readonly hidden = new EventEmitter<void>();
  readonly onDidChangeActive = this.active.event;
  readonly onDidAccept = this.accepted.event;
  readonly onDidHide = this.hidden.event;

  show(): void {
    this.shown = true;
  }

  hide(): void {
    this.shown = false;
    this.hidden.fire();
  }

  dispose(): void {
    this.shown = false;
  }

  /** The cursor rests on an entry. */
  highlight(label: string): void {
    this.activeItems = this.items.filter((i) => i.label === label);
    this.active.fire(this.activeItems);
  }

  /** Enter on an entry. */
  accept(label: string): void {
    this.selectedItems = this.items.filter((i) => i.label === label);
    this.accepted.fire();
  }

  /** Escape, or a click elsewhere. */
  escape(): void {
    this.hide();
  }
}

/** Every quick pick built so far, newest last. */
export const quickPicks: StubQuickPick[] = [];

export const window = {
  createStatusBarItem: (_alignment?: StatusBarAlignment, _priority?: number): StubStatusBarItem => {
    const item: StubStatusBarItem = {
      visible: false,
      show: () => {
        item.visible = true;
      },
      hide: () => {
        item.visible = false;
      },
      dispose: () => undefined,
    };
    statusBarItems.push(item);
    return item;
  },
  showInformationMessage: async (..._args: unknown[]): Promise<string | undefined> => undefined,
  showWarningMessage: async (..._args: unknown[]): Promise<string | undefined> => undefined,
  showErrorMessage: async (..._args: unknown[]): Promise<string | undefined> => undefined,
  setStatusBarMessage: (..._args: unknown[]): { dispose: () => void } => ({ dispose: () => undefined }),
  showInputBox: async (..._args: unknown[]): Promise<string | undefined> => undefined,
  createQuickPick: (): StubQuickPick => {
    const pick = new StubQuickPick();
    quickPicks.push(pick);
    return pick;
  },
  showTextDocument: async (..._args: unknown[]): Promise<undefined> => undefined,
  showQuickPick: async (items: readonly unknown[] | Promise<readonly unknown[]>, _options?: unknown): Promise<unknown> =>
    quickPick.choose(await items),
  createOutputChannel: (name: string) => ({
    name,
    appendLine: (): void => undefined,
    append: (): void => undefined,
    show: (): void => undefined,
    clear: (): void => undefined,
    dispose: (): void => undefined,
  }),
  createTreeView: <T>(viewId: string, options: { treeDataProvider?: unknown; dragAndDropController?: unknown }): StubTreeView<T> => {
    const view = new StubTreeView<T>(viewId, options.treeDataProvider, options.dragAndDropController);
    treeViews.push(view as StubTreeView<unknown>);
    return view;
  },
  registerWebviewViewProvider: (viewId: string, provider: unknown): { dispose: () => void } => {
    webviewViewProviders.push({ viewId, provider });
    return { dispose: () => undefined };
  },
  registerFileDecorationProvider: (..._args: unknown[]): { dispose: () => void } => ({ dispose: () => undefined }),
  // Runs the task right away and returns its result — there is no real
  // progress UI to drive in a test.
  withProgress: async <T>(_options: unknown, task: () => Promise<T> | PromiseLike<T>): Promise<T> => task(),
  // Made observable rather than fatal: reopening a terminal conversation
  // depends on it, and a test has to be able to check WHAT is sent.
  createTerminal: (_options: { cwd?: string; name?: string }): StubTerminal => ({
    sendText: () => undefined,
    show: () => undefined,
  }),
  tabGroups: stubTabGroups,
};

export enum ConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3,
}

export const workspace: {
  workspaceFolders: Array<{ uri: { fsPath: string } }> | undefined;
  getConfiguration: (section?: string) => {
    get: (key: string) => unknown;
    inspect: (key: string) => undefined;
    update: (key: string, value: unknown, target?: ConfigurationTarget) => Promise<void>;
  };
  onDidChangeConfiguration: (listener: (e: { affectsConfiguration: (section: string) => boolean }) => void) => {
    dispose: () => void;
  };
} = {
  workspaceFolders: undefined,
  // No editor setting is ever set in a test: what `legacySettings` does with
  // an absent one is exactly what matters — see settingsFromEditor, tested on
  // its own in test/settings.test.ts — and an absent `showTabs` reads as the
  // editor default (settings/tabs.ts, tested in test/tabs-mode.test.ts).
  getConfiguration: (_section?: string) => ({
    get: (_key: string) => undefined,
    inspect: (_key: string) => undefined,
    update: async () => undefined,
  }),
  onDidChangeConfiguration: () => ({ dispose: () => undefined }),
};

export const commands = {
  executeCommand: async (..._args: unknown[]): Promise<unknown> => undefined,
  registerCommand: (command: string, callback: (...args: unknown[]) => unknown): { dispose: () => void } => {
    registeredCommands.push({ command, callback });
    return { dispose: () => undefined };
  },
};

// `value` is typed `unknown` (the real API declares it `any`) so that the code
// reading it is forced to validate it before use, never to cast it.
export class DataTransferItem {
  constructor(public readonly value: unknown) {}

  // The real API's: a string as is, anything else as JSON.
  async asString(): Promise<string> {
    return typeof this.value === 'string' ? this.value : JSON.stringify(this.value);
  }
}

export enum QuickPickItemKind {
  Separator = -1,
  Default = 0,
}

/**
 * The extension host's own DataTransfer, rule for rule: SEVERAL items may
 * share one MIME type, `get` returns only the FIRST of them, `set` replaces
 * them all, and iterating yields every one.
 *
 * The several-items case is not hypothetical. A drop coming from ANOTHER view
 * reaches `handleDrop` with two items under the dragged view's type — first
 * the editor's own description of the drag, then what that view's
 * `handleDrag` set — and only a drop within one view gets its value put back
 * in place. A stub that held one item per type hid exactly that.
 */
export class DataTransfer {
  private readonly items = new Map<string, DataTransferItem[]>();

  get(mimeType: string): DataTransferItem | undefined {
    return this.items.get(mimeType.toLowerCase())?.[0];
  }

  set(mimeType: string, item: DataTransferItem): void {
    this.items.set(mimeType.toLowerCase(), [item]);
  }

  /** Test-only: what the editor does when it builds a drop's transfer. */
  append(mimeType: string, item: DataTransferItem): void {
    const key = mimeType.toLowerCase();
    this.items.set(key, [...(this.items.get(key) ?? []), item]);
  }

  forEach(callback: (item: DataTransferItem, mimeType: string, transfer: DataTransfer) => void): void {
    for (const [mimeType, items] of this.items) for (const item of items) callback(item, mimeType, this);
  }

  *[Symbol.iterator](): IterableIterator<[string, DataTransferItem]> {
    for (const [mimeType, items] of this.items) for (const item of items) yield [mimeType, item];
  }
}
