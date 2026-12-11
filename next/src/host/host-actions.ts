/**
 * What the extension does when a view asks: the actions the view posts
 * (shared/actions.ts, run by actions.ts), the right-click items (menus.ts), a
 * click on a conversation, a closed one resumed. This is the wiring of those
 * to the editor's own API and the engine's commands; what each one does lives
 * in the modules it calls.
 */
import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import type { SessionProcess } from '../../../src/process/classify';
import { readClosed } from '../../../src/closed/store';
import { artifactProjectsFile, closedFile, groupsFile, settingsFile } from '../../../src/paths';
import { SKILL_NAME } from '../../../src/skill/install';
import { tabsTarget } from '../../../src/settings/tabs';
import type { Action, ActionResult } from '../shared/actions';
import type { ReopenOutcome, Snapshot } from '../shared/protocol';
import { runAction, type Copied } from './actions';
import type { ArtifactOpener } from './artifact-open';
import type { CloudActions } from './cloud';
import { pickFolderColor } from './folder-color';
import { pickSessionsFolder } from './folder-pick';
import { applyIdeTheme } from './ide-theme';
import type { MenuDeps } from './menus';
import { openSession, reopenClosed } from './open-session';
import type { Preferences } from './preferences';
import { locateProcess, type ProcessDeps } from './processes';
import type { Say } from './say';
import { ensureTidyRulesFile, tidyRulesFile } from './tidy';

/** The editor's tab bar setting, read where it lives (src/settings/tabs.ts). */
export const editorConfig = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('workbench.editor');

/** The status bar line after a copy — the classic interface's wording, so its translations apply. */
function copiedMessage(what: Copied, text: string, t: Say): string {
  switch (what) {
    case 'id':
      return t('Koh-Vibe: conversation ID copied');
    case 'link':
      return t('Koh-Vibe: link copied');
    case 'pid':
      return t('Koh-Vibe: pid {0} copied', text);
    case 'command':
      return t('Koh-Vibe: command copied');
  }
}

export interface HostActionsDeps {
  home: string;
  prefs: Preferences;
  t: Say;
  cloud: CloudActions;
  processes: ProcessDeps;
  /** Ends the processes of a confirmed kill. */
  kill(targets: readonly SessionProcess[]): number;
  /** Whether the engine started: its commands exist only then. */
  engineRuns(): Promise<boolean>;
  artifacts: ArtifactOpener;
  tidy(): Promise<ActionResult>;
  hub: { refresh(): Promise<void>; readonly current: Snapshot | undefined };
  openCockpit(sessionId?: string): void;
  /** Every open view starts again: its strings are built at load. */
  reloadViews(): void;
}

export interface HostActions {
  act(action: Action): Promise<ActionResult>;
  /** A click on a conversation: the engine brings its tab forward, the cockpit opens on it without an engine. */
  focus(sessionId: string): void;
  reopen(sessionId: string): Promise<ReopenOutcome>;
  menuDeps: MenuDeps;
}

export function hostActions(deps: HostActionsDeps): HostActions {
  const { home, prefs, t, cloud, processes: procs, kill, engineRuns, artifacts, tidy, hub, openCockpit, reloadViews } = deps;
  const rulesFile = tidyRulesFile(home);

  const focus = (sessionId: string): void => {
    void openSession(sessionId, {
      engineRuns,
      run: (cmd, id) => vscode.commands.executeCommand(cmd, id),
      fallback: (id) => openCockpit(id),
    });
  };

  const menuDeps: MenuDeps = {
    act: (a) => act(a),
    open: (id) => focus(id),
    sheet: (id) => openCockpit(id),
    reopen: (id) => void reopen(id),
    openUrl: (url) => void vscode.env.openExternal(vscode.Uri.parse(url)),
    openArtifact: (slug, where) => void artifacts.open(slug, where),
    ask: (prompt, value) => vscode.window.showInputBox({ prompt, value }),
    pickColor: (current) => pickFolderColor(current, t, (items, placeHolder) => vscode.window.showQuickPick(items, { placeHolder })),
    pickFolder: (current) => pickSessionsFolder(hub.current?.folders ?? [], current, t, (items, placeHolder) => vscode.window.showQuickPick(items, { placeHolder })),
    confirm: async (message, yes) => (await vscode.window.showWarningMessage(message, { modal: true }, yes)) === yes,
    say: (message) => void vscode.window.setStatusBarMessage(message, 4000),
    t,
    projectSlugs: (project) => (hub.current?.artifacts?.items ?? []).filter((x) => x.project === project).map((x) => x.slug),
    report: (r) => {
      if (r.ok) return;
      const text = {
        engine: t('Koh-Vibe’s engine did not start, so this cannot be done. The « Koh-Vibe » output says why.'),
        cloud: t('claude.ai did not take it (signed out, or refused). The « Koh-Vibe » output says why.'),
        stale: t('That changed in the meantime: nothing was done.'),
        failed: t('That did not go through. Nothing was changed.'),
      }[r.error];
      void vscode.window.showWarningMessage(`Koh-Vibe: ${text}`);
    },
  };

  const reopen = (sessionId: string): Promise<ReopenOutcome> =>
    reopenClosed(sessionId, {
      read: async (id) => (await readClosed(closedFile(home))).closed.find((e) => e.id === id),
      engineRuns,
      run: (cmd, arg) => vscode.commands.executeCommand(cmd, arg),
    });

  // « Adapt the theme to the IDE » (ide-theme.ts): written to the user's
  // settings (every window, every workspace), the original kept once in the
  // editor's state and given back whole.
  const ideTheme = (mode: 'adapt' | 'restore'): Promise<void> => {
    const workbench = vscode.workspace.getConfiguration('workbench');
    return applyIdeTheme(mode, {
      customizations: () => workbench.inspect('colorCustomizations')?.globalValue,
      colorTheme: () => workbench.get<string>('colorTheme'),
      write: (value) => workbench.update('colorCustomizations', value, vscode.ConfigurationTarget.Global),
      backup: () => prefs.ideBackup(),
      keepBackup: (backup) => prefs.setIdeBackup(backup),
      tune: () => prefs.theme().current,
    });
  };

  // What the view asks to change: shared files through the engine's stores,
  // the rest handed to the engine's commands (actions.ts). The watcher sees the files
  // change and rebuilds; a refresh right away keeps the click from lagging.
  const act = async (action: Action): Promise<ActionResult> => {
    const result = await runAction(action, {
      groupsFile: groupsFile(home),
      settingsFile: settingsFile(home),
      newId: () => randomUUID(),
      engineRuns,
      run: (cmd, ...args) => vscode.commands.executeCommand(cmd, ...args),
      artifactProjectsFile: artifactProjectsFile(home),
      copy: async (text, what) => {
        await vscode.env.clipboard.writeText(text);
        vscode.window.setStatusBarMessage(copiedMessage(what, text, t), 3000);
      },
      open: (url) => void vscode.env.openExternal(vscode.Uri.parse(url)),
      cloud,
      locate: (pid) => locateProcess(procs, pid),
      confirmKill: async (plan) => {
        const confirm = t('Terminate');
        const answer = await vscode.window.showWarningMessage(plan.message, { modal: true, ...(plan.detail === undefined ? {} : { detail: plan.detail }) }, confirm);
        return answer === confirm;
      },
      kill,
      // Written where it is SEEN: the narrowest scope already setting it (`tabsTarget`).
      setEditorTabs: async (mode) => {
        const target = tabsTarget(editorConfig().inspect('showTabs') ?? {});
        await editorConfig().update(
          'showTabs',
          mode,
          target === 'workspaceFolder' ? vscode.ConfigurationTarget.WorkspaceFolder : target === 'workspace' ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global,
        );
      },
      // Every view starts again in the new language: its strings are built at load.
      setLanguage: async (choice) => {
        await prefs.setLanguage(choice);
        reloadViews();
      },
      tidy,
      setTidyAsk: (ask) => prefs.setTidyAsk(ask),
      // Said once done: the editor repaints, but the click gave no other sign.
      ideTheme: async (mode) => {
        await ideTheme(mode);
        void vscode.window.showInformationMessage(
          mode === 'adapt'
            ? t('Koh-Vibe: the code editor now wears Koh-Vibe’s colours. « The editor’s » puts yours back.')
            : t('Koh-Vibe: the editor’s colours are back as they were.'),
        );
      },
      setArtifactOpen: (where) => prefs.setArtifactOpen(where),
      setMachineLook: (look) => prefs.setMachineLook(look),
      setMachineInCockpit: (on) => prefs.setMachineInCockpit(on),
      // The code editor wears Koh-Vibe's colours only once « Koh-Vibe's » was
      // picked for its background (15/11, organisms/ThemeEditor.tsx); from then on it follows
      // the tuning, until « The editor's » gives its own colours back.
      setTheme: async (theme) => {
        await prefs.setTheme(theme);
        if (theme.current.ground === 'koh' && prefs.ideBackup() !== undefined) await ideTheme('adapt');
      },
      // As a folder rule (src/groups/rules.ts): a conversation that starts with
      // a title, the skill and the file, left in the input unsent.
      tidyRules: async (mode) => {
        await ensureTidyRulesFile(rulesFile);
        if (mode === 'open') {
          await vscode.window.showTextDocument(vscode.Uri.file(rulesFile));
          return;
        }
        await vscode.commands.executeCommand(
          'claude-vscode.editor.open',
          undefined,
          t(
            'Artifact tidying rule\n\nUse the {0} skill. The rules of the Koh-Vibe agent that files the claude.ai artifacts under projects are in {1}.\nAsk me which rule to add.',
            SKILL_NAME,
            rulesFile,
          ),
        );
      },
    });
    void hub.refresh();
    return result;
  };

  return { act, focus, reopen, menuDeps };
}
