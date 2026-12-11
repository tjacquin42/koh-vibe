/**
 * Where the snapshot comes from: what is on disk (snapshot.ts) plus what only
 * the extension can read — the editor, the transcripts, the process table —
 * and only while a view shows it (view-state.ts).
 */
import { homedir } from 'node:os';
import { hooksInstalled } from '../../../src/hooks/settings-file';
import { readSessions } from '../../../src/spool/persist';
import { spoolDirs } from '../../../src/paths';
import { parseTabsMode } from '../../../src/settings/tabs';
import type { Engine } from '../../../src/extension';
import type { TranscriptStats } from '../../../src/transcript/reader';
import type { ActiveTabView, Snapshot, SpendView } from '../shared/protocol';
import { ActivityIndex } from './activity/index';
import { buildSheet, readAgentMetas } from './activity/sheet';
import { toActivityView } from './activity/view';
import type { ArtifactOpener } from './artifact-open';
import type { CloudActions } from './cloud';
import type { Preferences } from './preferences';
import { scanProcesses, type ProcessDeps } from './processes';
import { buildSnapshot, namesFrom } from './snapshot';
import { Spend } from './spend';
import { readTidyRules } from './tidy';
import type { ViewState } from './view-state';

/** The longest the first list waits for the conversations' names. */
const NAMES_WAIT_MS = 8_000;

/** How often the conversations' spending is read again while the Usage tab is open. */
const SPEND_EVERY_MS = 30_000;

export interface SourceDeps {
  home: string;
  prefs: Preferences;
  view: ViewState;
  cloud: Pick<CloudActions, 'refresh'>;
  artifacts: ArtifactOpener;
  /** The engine, once it has started — `undefined` if it did not (engine.ts). */
  engine: Promise<Engine | undefined>;
  processes: ProcessDeps;
  /** Claude Code's transcripts, `~/.claude/projects`. */
  transcriptsDir: string;
  rulesFile: string;
  /** Claude Code's own settings file, where its hooks are listed. */
  claudeSettingsFile(): string;
  activeTab: { current(now: number): Promise<ActiveTabView | undefined>; restored(now: number): Promise<ReadonlySet<string>> };
  /** What the editor says: its name, its tab bar setting, whether this window has the focus. */
  editor: { name: string; showTabs(): unknown; focused(): boolean };
  /** Asks for another build: a reading that finished in the background has something to show. */
  refresh(): Promise<void>;
}

export class SnapshotSource {
  private readonly spend: Spend;
  private spendAt = 0;
  private activity: ActivityIndex | undefined;
  /**
   * The engine's incremental transcript readings, from which a conversation
   * gets its name. The names come from the transcripts, and the engine goes
   * over those for both interfaces: its readings are taken as they are
   * (Engine.transcripts), so that no transcript is read twice. The first build
   * waits for its first pass (15/11): a list shown before carried the folder's
   * name on every conversation — « DEV » everywhere — until the names came.
   * The view shows its loading screen meanwhile. Capped, so a slow disk never
   * keeps the list away for good.
   */
  private names: Map<string, TranscriptStats> | undefined;
  private warming: Promise<void> | undefined;

  constructor(private readonly deps: SourceDeps) {
    this.spend = new Spend(deps.transcriptsDir);
  }

  async build(): Promise<Snapshot> {
    const { deps } = this;
    // The shared lists, asked again only while a view shows them and at most
    // every five minutes (Feed): a write lands in the cache file, which the
    // watcher turns into the next build.
    for (const what of ['artifacts', 'routines'] as const) {
      if (deps.view.showing(what)) void deps.cloud.refresh(what, false);
    }
    if (this.names === undefined) await this.namesOrWait();
    // Independent readings, asked together: the editor's memento (a `sqlite3`) and
    // the hooks file, the rules file, whether the editor has a browser. The two
    // reads of the memento stay in one chain — the second finds what the first read.
    const [rules, integratedBrowser, tabs, hooks] = await Promise.all([
      readTidyRules(deps.rulesFile),
      deps.artifacts.hasBrowser(),
      this.tabsInFront(),
      hooksInstalled(deps.claudeSettingsFile()),
    ]);
    return buildSnapshot(deps.home, Date.now(), {
      asIs: {
        editorTabs: parseTabsMode(deps.editor.showTabs()),
        tidy: { ask: deps.prefs.tidyAsk(), rules },
        theme: deps.prefs.theme(),
        artifactOpen: deps.artifacts.where(),
        machineLook: deps.prefs.machineLook(),
        machineInCockpit: deps.prefs.machineInCockpit(),
        editor: { name: deps.editor.name, integratedBrowser },
        ...(tabs.active === undefined ? {} : { activeTab: tabs.active }),
        focused: deps.editor.focused(),
        ...this.spendExtra(),
        hooksInstalled: hooks,
      },
      restored: tabs.restored,
      ...(this.names === undefined ? {} : { transcripts: this.names }),
      // Shown by the Processes tab and by a conversation's sheet, and read for them only (16/11).
      processes: async (callsOf) => (deps.view.showing('processes') || deps.view.sheetFor !== undefined ? scanProcesses(deps.processes, Date.now(), callsOf) : undefined),
      // Transcripts are read only while a cockpit is open to show them, and the
      // index is dropped with the last cockpit: reopened, it reads its window again.
      activity: async (known) => {
        if (!deps.view.cockpitOpen) {
          this.activity = undefined;
          return undefined;
        }
        this.activity ??= new ActivityIndex(deps.transcriptsDir);
        if (!deps.view.cockpitHidden) await this.activity.refresh(Date.now());
        return toActivityView(this.activity.states, known);
      },
      sheet: async () => {
        const id = deps.view.sheetFor;
        if (!deps.view.cockpitOpen || this.activity === undefined || id === undefined) return undefined;
        const states = this.activity.states.filter((s) => s.sessionId === id);
        return buildSheet(states, id, await readAgentMetas(states), homedir());
      },
    });
  }

  /** Which conversations spent the most (spend.ts): read only while the Usage tab is open, at most every 30 seconds, and shown with the next build. */
  private spendExtra(): { spend?: SpendView } {
    if (!this.deps.view.showing('usage')) return {};
    if (Date.now() - this.spendAt > SPEND_EVERY_MS) {
      this.spendAt = Date.now();
      void this.spend.refresh(Date.now()).then(() => this.deps.refresh(), () => undefined);
    }
    const now = this.spend.current();
    return now === undefined ? {} : { spend: now };
  }

  /** The conversation tab in front, and the conversations whose tab is open (active-tab.ts). */
  private async tabsInFront(): Promise<{ active: ActiveTabView | undefined; restored: ReadonlySet<string> }> {
    const now = Date.now();
    const active = await this.deps.activeTab.current(now);
    return { active, restored: await this.deps.activeTab.restored(now) };
  }

  private async namesOrWait(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([this.warmNames(), new Promise((done) => (timer = setTimeout(done, NAMES_WAIT_MS)))]);
    } finally {
      clearTimeout(timer);
    }
  }

  private warmNames(): Promise<void> {
    this.warming ??= (async () => {
      const started = await this.deps.engine;
      const read = started?.transcripts ?? new Map<string, TranscriptStats>();
      try {
        // Without an engine, the same pass is made here.
        if (started === undefined) await namesFrom(await readSessions(spoolDirs(this.deps.home)), read);
        else await started.named;
      } finally {
        this.names = read;
        void this.deps.refresh();
      }
    })();
    return this.warming;
  }
}
