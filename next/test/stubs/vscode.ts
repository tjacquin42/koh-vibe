/**
 * The slice of the `vscode` API the host touches, with just enough behaviour
 * to drive `activate()` end to end. Everything registered is recorded in
 * `recorded`, which tests read and reset.
 */

export enum ExtensionMode {
  Production = 1,
  Development = 2,
  Test = 3,
}

export enum ViewColumn {
  Active = -1,
  One = 1,
}

export class Uri {
  private constructor(readonly fsPath: string) {}
  static file(path: string): Uri {
    return new Uri(path);
  }
  static joinPath(base: Uri, ...parts: string[]): Uri {
    return new Uri([base.fsPath, ...parts].join('/'));
  }
  static parse(value: string): Uri {
    return new Uri(value);
  }
  toString(): string {
    return this.fsPath.includes('://') ? this.fsPath : `file://${this.fsPath}`;
  }
}

export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

export class ThemeColor {
  constructor(readonly id: string) {}
}

export class FakeStatusBarItem {
  text = '';
  tooltip: string | undefined;
  command: string | undefined;
  name: string | undefined;
  backgroundColor: ThemeColor | undefined;
  visible = false;
  disposed = false;
  constructor(readonly alignment: StatusBarAlignment, readonly priority: number) {}
  show(): void {
    this.visible = true;
  }
  hide(): void {
    this.visible = false;
  }
  dispose(): void {
    this.disposed = true;
  }
}

type Listener<T> = (value: T) => unknown;

/** An editor event: what `vscode.Event` hands out, plus `fire`, which the test calls where the editor would. */
export class FakeEmitter<T> {
  private listeners: Listener<T>[] = [];
  readonly event = (listener: Listener<T>): { dispose(): void } => {
    this.listeners.push(listener);
    return { dispose: () => (this.listeners = this.listeners.filter((l) => l !== listener)) };
  };
  async fire(value: T): Promise<void> {
    await Promise.all([...this.listeners].map((l) => l(value)));
  }
  get count(): number {
    return this.listeners.length;
  }
}

export class FakeWebview {
  html = '';
  options: unknown = {};
  readonly cspSource = 'vscode-resource:';
  readonly posted: unknown[] = [];
  private listeners: Listener<unknown>[] = [];
  postMessage(message: unknown): Promise<boolean> {
    this.posted.push(message);
    return Promise.resolve(true);
  }
  onDidReceiveMessage(listener: Listener<unknown>): { dispose(): void } {
    this.listeners.push(listener);
    return { dispose: () => (this.listeners = this.listeners.filter((l) => l !== listener)) };
  }
  /** What the page would post: resolves once every listener has finished. */
  async receive(message: unknown): Promise<void> {
    await Promise.all(this.listeners.map((l) => l(message)));
  }
  asWebviewUri(uri: Uri): Uri {
    return uri;
  }
}

export class FakeWebviewView {
  readonly webview = new FakeWebview();
  /** Whether it shows: a sidebar folded away keeps its page, unseen. */
  visible = true;
  private disposeListeners: (() => void)[] = [];
  onDidDispose(listener: () => void): { dispose(): void } {
    this.disposeListeners.push(listener);
    return { dispose: () => undefined };
  }
  dispose(): void {
    for (const l of this.disposeListeners) l();
  }
}

export class FakePanel extends FakeWebviewView {
  iconPath: unknown;
  revealed = 0;
  private readonly viewState = new FakeEmitter<{ webviewPanel: FakePanel }>();
  readonly onDidChangeViewState = this.viewState.event;
  /** The tab goes behind another, or comes back in front. */
  async setVisible(visible: boolean): Promise<void> {
    this.visible = visible;
    await this.viewState.fire({ webviewPanel: this });
  }
  constructor(readonly viewType: string, readonly title: string) {
    super();
  }
  reveal(): void {
    this.revealed++;
  }
}

interface ViewProvider {
  resolveWebviewView(view: FakeWebviewView): void;
}

interface PanelSerializer {
  deserializeWebviewPanel(panel: FakePanel, state: unknown): Promise<void>;
}

export const recorded = {
  providers: new Map<string, ViewProvider>(),
  providerOptions: new Map<string, { webviewOptions?: { retainContextWhenHidden?: boolean } } | undefined>(),
  serializers: new Map<string, PanelSerializer>(),
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  panels: [] as FakePanel[],
  output: [] as string[],
  /** The output channels opened, by name. */
  channels: [] as string[],
  statusItems: [] as FakeStatusBarItem[],
  opened: [] as string[],
  clipboard: [] as string[],
  statusMessages: [] as string[],
  config: new Map<string, unknown>(),
  /** The context keys set with `setContext`, by name. */
  contexts: new Map<string, unknown>(),
  /** The boxes shown, and what the person answers next (one answer per box, in order; none means dismissed). */
  warnings: [] as { message: string; modal: boolean; detail: string | undefined; items: string[] }[],
  infos: [] as string[],
  documents: [] as string[],
  answers: [] as string[],
  /** The editor's own events, fired by tests. */
  configChanged: new FakeEmitter<{ affectsConfiguration(section: string): boolean }>(),
  tabsChanged: new FakeEmitter<void>(),
  tabGroupsChanged: new FakeEmitter<void>(),
  windowState: new FakeEmitter<{ focused: boolean }>(),
  reset(): void {
    this.configChanged = new FakeEmitter();
    this.tabsChanged = new FakeEmitter();
    this.tabGroupsChanged = new FakeEmitter();
    this.windowState = new FakeEmitter();
    window.state.focused = true;
    this.providerOptions.clear();
    this.config.clear();
    this.contexts.clear();
    this.warnings.length = 0;
    this.infos.length = 0;
    this.documents.length = 0;
    this.answers.length = 0;
    this.clipboard.length = 0;
    this.statusMessages.length = 0;
    this.providers.clear();
    this.serializers.clear();
    this.commands.clear();
    this.panels.length = 0;
    this.output.length = 0;
    this.channels.length = 0;
    this.statusItems.length = 0;
    this.opened.length = 0;
  },
};

export const window = {
  showWarningMessage(message: string, ...rest: (string | { modal?: boolean; detail?: string })[]): Promise<string | undefined> {
    const options = rest.find((r) => typeof r !== 'string');
    const items = rest.filter((r): r is string => typeof r === 'string');
    recorded.warnings.push({ message, modal: options?.modal === true, detail: options?.detail, items });
    return Promise.resolve(recorded.answers.shift());
  },
  showInformationMessage(message: string, ..._items: string[]): Promise<string | undefined> {
    recorded.infos.push(message);
    return Promise.resolve(recorded.answers.shift());
  },
  showQuickPick<T>(_items: readonly T[], _options?: { placeHolder?: string }): Promise<T | undefined> {
    return Promise.resolve(undefined);
  },
  showTextDocument(uri: Uri): Promise<void> {
    recorded.documents.push(uri.fsPath);
    return Promise.resolve();
  },
  /** No tab open, as in a window that has none: the API always has a group. */
  tabGroups: {
    all: [] as unknown[],
    activeTabGroup: { tabs: [] as unknown[], activeTab: undefined as unknown },
    onDidChangeTabs: (listener: Listener<void>) => recorded.tabsChanged.event(listener),
    onDidChangeTabGroups: (listener: Listener<void>) => recorded.tabGroupsChanged.event(listener),
  },
  state: { focused: true },
  onDidChangeWindowState: (listener: Listener<{ focused: boolean }>) => recorded.windowState.event(listener),
  setStatusBarMessage(text: string, _ms?: number) {
    recorded.statusMessages.push(text);
    return { dispose: () => undefined };
  },
  createOutputChannel(name: string) {
    recorded.channels.push(name);
    return { appendLine: (line: string) => recorded.output.push(line), dispose: () => undefined };
  },
  registerWebviewViewProvider(id: string, provider: ViewProvider, options?: { webviewOptions?: { retainContextWhenHidden?: boolean } }) {
    recorded.providers.set(id, provider);
    recorded.providerOptions.set(id, options);
    return { dispose: () => recorded.providers.delete(id) };
  },
  createStatusBarItem(alignment: StatusBarAlignment, priority: number) {
    const item = new FakeStatusBarItem(alignment, priority);
    recorded.statusItems.push(item);
    return item;
  },
  registerWebviewPanelSerializer(viewType: string, serializer: PanelSerializer) {
    recorded.serializers.set(viewType, serializer);
    return { dispose: () => recorded.serializers.delete(viewType) };
  },
  createWebviewPanel(viewType: string, title: string) {
    const panel = new FakePanel(viewType, title);
    recorded.panels.push(panel);
    return panel;
  },
};

export const commands = {
  registerCommand(id: string, run: (...args: unknown[]) => unknown) {
    recorded.commands.set(id, run);
    return { dispose: () => recorded.commands.delete(id) };
  },
  getCommands(_filterInternal?: boolean): Promise<string[]> {
    return Promise.resolve([...recorded.commands.keys()]);
  },
  executeCommand(id: string, ...args: unknown[]): Promise<unknown> {
    if (id === 'setContext') {
      recorded.contexts.set(String(args[0]), args[1]);
      return Promise.resolve();
    }
    const run = recorded.commands.get(id);
    return run === undefined ? Promise.reject(new Error(`command '${id}' not found`)) : Promise.resolve(run(...args));
  },
};

export const env = {
  language: 'fr',
  openExternal(uri: Uri): Promise<boolean> {
    recorded.opened.push(uri.toString());
    return Promise.resolve(true);
  },
  clipboard: {
    writeText(text: string): Promise<void> {
      recorded.clipboard.push(text);
      return Promise.resolve();
    },
  },
};

export enum ConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3,
}

export const workspace = {
  workspaceFolders: [{ uri: Uri.file('/work/open-folder') }],
  getConfiguration(section: string) {
    return {
      get: (key: string): unknown => recorded.config.get(`${section}.${key}`),
      inspect: (key: string) => ({ globalValue: recorded.config.get(`${section}.${key}`) }),
      update: (key: string, value: unknown, _target?: ConfigurationTarget): Promise<void> => {
        recorded.config.set(`${section}.${key}`, value);
        return Promise.resolve();
      },
    };
  },
  onDidChangeConfiguration: (listener: Listener<{ affectsConfiguration(section: string): boolean }>) => recorded.configChanged.event(listener),
};

export const l10n = {
  t(message: string, ...args: unknown[]): string {
    return message.replace(/\{(\d+)\}/g, (m, i: string) => {
      const v = args[Number(i)];
      return v === undefined ? m : String(v);
    });
  },
};
