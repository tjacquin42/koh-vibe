import * as vscode from 'vscode';
import { realEngine, startEngine, type StartEngine } from './engine';
import { ActiveTab } from './active-tab';
import { artifactProjectsFile, claudeHome, claudeSessionsDir, claudeSettingsFile, kohVibeHome } from '../../../src/paths';
import { dirname, join } from 'node:path';
import { artifactOpener } from './artifact-open';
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
import { watchHome } from './watch';
import { pollRunningRoutines } from './routine-poll';
import { Surfaces } from './surfaces';
import { viewActions } from './view-actions';
import { OUTPUT_CHANNEL } from '../../../src/ui/view-host';

export { COCKPIT_PANEL, SIDEBAR_VIEW };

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
    // Another tab in front: the list marks its conversation.
    ...watchActiveTab(() => {
      activeTab.forget();
      void hub.refresh();
    }),
    // The window gaining or losing the focus — another window took a conversation forward.
    vscode.window.onDidChangeWindowState(() => void hub.refresh()),
    pollRunningRoutines({ view, cloud, current: () => hub.current }),
    // The tab bar changed from the editor's own settings: the settings panel follows.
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

  const host = hostActions({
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
    openCockpit: (sessionId) => surfaces.openCockpit(sessionId),
    reloadViews: () => surfaces.reload(),
  });
  const surfaces: Surfaces = new Surfaces({
    context,
    prefs,
    hub,
    view,
    actions: (surface) => viewActions(surface, { view, hub, cloud, artifacts, host, openCockpit: (sessionId) => surfaces.openCockpit(sessionId) }),
  });
  context.subscriptions.push(...surfaces.register());
}

export function deactivate(): void {
  // Everything hangs off context.subscriptions.
}
