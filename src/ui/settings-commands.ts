import * as vscode from 'vscode';
import type { AppSettings } from '../settings/model';
import { writeSettings } from '../settings/store';
import { parseTabsMode, TABS_MODES, tabsTarget, type TabsMode } from '../settings/tabs';
import { SETTING_TOGGLES, tabsModeLabel, type SettingToggle } from './footer-tree';

export interface SettingsCommandDeps {
  settingsPath: string;
  /** The settings as last read. */
  settings(): AppSettings;
  /** Writes a checkbox, and draws what it changes. */
  toggle(key: SettingToggle, on: boolean): Promise<void>;
  /** Plays the chime at a volume, 0 to 1: a level is chosen by ear. */
  play(volume: number): void;
  render(): Promise<void>;
}

const editorConfig = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('workbench.editor');

const CONFIGURATION_TARGET = {
  global: vscode.ConfigurationTarget.Global,
  workspace: vscode.ConfigurationTarget.Workspace,
  workspaceFolder: vscode.ConfigurationTarget.WorkspaceFolder,
} as const;

/** The rows of the settings view: a checkbox flipped, the editor's tabs, the chime volume. */
export function registerSettingsCommands(deps: SettingsCommandDeps): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('kohVibe.toggleSetting', (key: unknown) => {
      const toggle = SETTING_TOGGLES.find((k) => k === key);
      return toggle === undefined ? undefined : deps.toggle(toggle, !deps.settings()[toggle]);
    }),
    vscode.commands.registerCommand('kohVibe.chooseTabs', async () => {
      const current = parseTabsMode(editorConfig().get('showTabs'));
      const describe: Record<TabsMode, string> = {
        multiple: vscode.l10n.t('Every open file and conversation has its tab'),
        single: vscode.l10n.t('Only the current one, as a title — switch from the session list'),
        none: vscode.l10n.t('No tab bar at all'),
      };
      const chosen = await vscode.window.showQuickPick(
        TABS_MODES.map((mode) => ({ label: tabsModeLabel(mode), description: describe[mode], picked: mode === current, mode })),
        { title: vscode.l10n.t('Editor tabs') },
      );
      if (chosen === undefined || chosen.mode === current) return;
      // Written where it is SEEN: the narrowest scope that already sets it (settings/tabs.ts).
      await editorConfig().update('showTabs', chosen.mode, CONFIGURATION_TARGET[tabsTarget(editorConfig().inspect('showTabs') ?? {})]);
    }),
    vscode.commands.registerCommand('kohVibe.chooseVolume', async () => {
      const steps = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
      // `createQuickPick` and not `showQuickPick`: only the built form exposes
      // `onDidChangeActive`, hence a level that is heard as the arrow keys
      // move — setting a volume without hearing it means waiting for a real
      // chime to know what was chosen.
      const picker = vscode.window.createQuickPick();
      picker.title = vscode.l10n.t('Chime volume');
      picker.placeholder = vscode.l10n.t('The arrow keys play each level');
      picker.items = steps.map((p) => ({ label: `${p} %` }));
      picker.onDidChangeActive((active) => {
        const item = active[0];
        if (item !== undefined) deps.play(Number.parseInt(item.label, 10) / 100);
      });
      const chosen = await new Promise<string | undefined>((resolve) => {
        picker.onDidAccept(() => resolve(picker.selectedItems[0]?.label));
        picker.onDidHide(() => resolve(undefined));
        picker.show();
      });
      picker.dispose();
      if (chosen === undefined) return;
      await writeSettings(deps.settingsPath, { volume: Number.parseInt(chosen, 10) / 100 });
      await deps.render();
    }),
  ];
}
