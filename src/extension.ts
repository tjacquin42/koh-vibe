import { randomUUID } from 'node:crypto';
import { editorViews, type ViewHost } from './ui/view-host';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import * as vscode from 'vscode';
import { declineSkill, refreshSkill, replaceSkill, skillPaths } from './skill/install';
import { claudeHome, claudeSessionsDir, closedFile, groupsFile, kohVibeHome, legacyHome, settingsFile, spoolDirs } from './paths';
import { readLiveSessions } from './claude/registry';
import { rescanLiveSessions } from './claude/rescan';
import { snapshot, tableOf, type ProcTable } from './process/scan';
import { processesBySession } from './process/sessions';
import { findOrphans, reattachDetached, subtreeOf, type Orphan } from './process/orphans';
import { AgentIndex, withAgents } from './process/agents';
import { killAll, killPlan } from './process/kill';
import { copyableCommand, type SessionProcess } from './process/classify';
import { ProcessesTree, orphanOfNode } from './ui/process-tree';
import { dormantSessions, mergeDormant, parseEditorMemento, readEditorMemento, readStateItem, shownSession, type ClaudeTab } from './claude/dormant';
import { CLAUDE_STATE_KEY, findTranscript, listingFolder, parseHiddenSessionIds, sessionListedIn } from './claude/listed';
import { isClaudeTabAt, locateClaudeTab, locateClaudeTabToClose, revealTabAt, sessionOfClaudeTab, type TabPosition } from './claude/reveal';
import { temporaryToExpire } from './store/temporary';
import { visibleSessions } from './store/visible';
import { openSessions } from './store/open';
import { newSessionAmong } from './store/new-session';
import { claims } from './focus/claims';
import { VanishWatch } from './store/vanish';
import { readClosed, rememberClosed } from './closed/store';
import { toClosedEntry, type ClosedEntry } from './closed/model';
import { reopenClosedSession } from './closed/reopen';
import { closedSource } from './closed/source';
import { readSettings, seedSettings, writeSettings } from './settings/store';
import { defaultSettings, settingsFromEditor, settingsPatch, type AppSettings } from './settings/model';
import { migrateLegacyHome } from './store/migrate';
import { readUsage, refreshFromApi } from './usage/reader';
import { chimeFor, statusesOf, type ChimeEvent } from './sound/model';
import { availableSounds, NO_SOUND, playFile, playNamed, soundDirs } from './sound/player';
import { EVENT_TITLE, FooterTree, SETTING_TOGGLES, tabsModeLabel, type SettingToggle, type SoundSettings } from './ui/footer-tree';
import { parseTabsMode, TABS_MODES, tabsTarget, type TabsMode } from './settings/tabs';
import { UsageView } from './ui/usage-view';
import { OpenedHere } from './claude/opened-here';
import { ClosedTree, closedIdOfNode } from './ui/closed-tree';
import { registerCloudViews } from './ui/cloud-views';
import { Reopening } from './ui/reopening';
import { showBusy } from './ui/busy';
import { dropEndedWithoutTranscript, ensureDirs, hideSession, readSession, readSessions, removeSession, writeSession } from './spool/persist';
import { appendLocalEvent, SpoolWatcher } from './spool/watcher';
import {
  applyDrop, colorGroupCommand, createGroupCommand, deleteGroupCommand, fileArtifactsCommand, fileSessionCommand,
  renameGroupCommand, reorderGroupsCommand, runGroupAction, soundGroupCommand, soundSessionCommand,
} from './groups/commands';
import { colorChoice, GROUP_COLORS, NO_COLOR_LABEL } from './ui/colors';
import { readGroups } from './groups/store';
import { addRulePrompt, ensureRulesFile } from './groups/rules';
import { CHIME_EVENTS, isFiled, soundFor } from './groups/model';
import { searchItems, type SearchItem } from './ui/search';
import { artifactUrl } from './artifacts/model';
import { installedCount, installLibrary, LIBRARY, librarySoundsDir, removeLibrary } from './sound/library';
import { readTranscript, type TranscriptStats } from './transcript/reader';
import { withTokens } from './transcript/tokens';
import { SessionsTree, folderArtifactOfNode, groupIdOfNode, processOfNode, sessionIdOfNode } from './ui/tree';
import { decorationColorOf } from './ui/decorations';
import { StatusSummary } from './ui/statusbar';
import { readBuildStamp, versionLabel } from './ui/version';
import { sessionLabel } from './ui/labels';
import { FocusBroker } from './focus/broker';
import { acknowledgeClickedSession, acknowledgeVisibleSessions } from './focus/acknowledge';
import { closeSessionHere, needsConfirmation, requestCloseSession, sleepSessionHere } from './close/close';
import { claudeTabsOf, closeSessionTab, vscodeTabs, type CloseOutcome } from './close/tabs';
import { countKohEntries } from './hooks/installer';
import { removeRetiredFiles, upgradeInstalledHooks } from './hooks/upgrade';
import type { Session } from './events/types';
import { GUARD_TIMEOUT_MS, ReentrantGuard } from './lib/reentrant-guard';

const REFRESH_MS = 2_000;
/**
 * A second look at the registry after activation. When the editor starts,
 * Claude Code restores its tabs and spawns their processes over several
 * seconds, and the first look — taken before the first render — may run
 * before the last of them is listed. Long enough to cover a slow start,
 * short enough that a conversation removed from the list on purpose is not
 * brought back a minute later.
 */
const RESCAN_LATE_MS = 20_000;
/**
 * How long after a conversation leaves the list a rescan looks for it again.
 * `SessionEnd` runs inside the dying process, which the registry still lists
 * at that instant; a few seconds later a clean exit has removed it, and a twin
 * in another editor — the case this exists for — is the only one left.
 */
const RESCAN_AFTER_VANISH_MS = 5_000;

/**
 * Brings the installed skill to this version — silently, the usual case. Asks
 * only when the copy there was edited by hand: replacing it keeps the edited
 * one in the backups, keeping it is remembered until the next version.
 */
async function offerSkillUpdate(paths: ReturnType<typeof skillPaths>): Promise<void> {
  let outcome;
  try {
    outcome = refreshSkill(paths);
  } catch {
    return;
  }
  if (outcome !== 'edited') return;
  const replace = vscode.l10n.t('Replace it');
  const keep = vscode.l10n.t('Keep mine');
  const answer = await vscode.window.showInformationMessage(
    vscode.l10n.t(
      'Koh-Vibe: a new version of the koh-vibe skill is available, but the copy in {0} was edited by hand. Replace it? Your copy is kept in the backups.',
      paths.target,
    ),
    replace,
    keep,
  );
  try {
    if (answer === replace) replaceSkill(paths);
    else if (answer === keep) declineSkill(paths);
  } catch {
    void vscode.window.showWarningMessage(vscode.l10n.t('Koh-Vibe: the koh-vibe skill could not be updated.'));
  }
}

/**
 * `views`: where the old tree views go — the editor's window, or nowhere when
 * Koh-Vibe 2 runs this engine under its own web views (ui/view-host.ts).
 */
export async function activate(context: vscode.ExtensionContext, views: ViewHost = editorViews): Promise<void> {
  const home = kohVibeHome();
  // Before everything else: ensureDirs would create the new root and make the
  // recovery impossible — it only runs while that root does not exist yet.
  const migrated = await migrateLegacyHome(legacyHome(), home);
  // The koh-vibe skill follows this version wherever it was installed
  // (src/skill/install.ts). Never awaited by anything, never fatal: a skill
  // left one version behind costs nothing, a dashboard that fails to start
  // costs everything.
  void offerSkillUpdate(skillPaths(context.extensionPath, home));
  const dirs = spoolDirs(home);
  // An installation made by an older version brought up to this one, in the
  // background: its hooks, its status line, and what it left behind (hooks/upgrade.ts).
  void upgradeInstalledHooks(join(homedir(), '.claude', 'settings.json'), dirs.backups);
  void removeRetiredFiles(home);
  const groupsPath = groupsFile(home);
  const settingsPath = settingsFile(home);
  // Given once, passed everywhere: the package's path is only known from here,
  // and it is what carries the two sounds of the default setting.
  const soundPaths = soundDirs(home, context.extensionPath);
  const closedPath = closedFile(home);
  // Claude Code's registry of running processes (`~/.claude/sessions/`): the
  // only source saying that a conversation is alive when its hooks are silent.
  const claudeRoot = claudeHome();
  const registryDir = claudeSessionsDir(claudeRoot);
  // The loading indicator around a rescan: while the flag is raised, the
  // title shows a spinning icon where the Refresh button was (package.json
  // switches the two on this context key), and the view runs its progress
  // bar. Visible at startup too, since the first rescan precedes the first
  // render.
  const RESCANNING = 'kohVibe.rescanning';
  const busy = {
    setBusy: (on: boolean) => vscode.commands.executeCommand('setContext', RESCANNING, on),
    progress: <T>(task: () => Promise<T>) =>
      views.withViewProgress('kohVibe.sessions', task),
  };
  // The editor's own memory of its tabs, kept next to our workspace storage:
  // the one place that knows about a restored Claude tab nobody has opened.
  const stateDb = context.storageUri === undefined ? undefined : join(dirname(context.storageUri.fsPath), 'state.vscdb');
  // The dormant tabs of THIS window (see claude/dormant.ts), in memory only —
  // and the ones the user removed from the list, which stay out until the
  // window reloads: there is no file to mark hidden.
  const dormant = new Map<string, Session>();
  const dismissed = new Set<string>();
  // Every Claude tab of the memento, by session: where a restored tab sits,
  // so that a click brings THAT tab to the front (claude/reveal.ts).
  const dormantTabs = new Map<string, ClaudeTab>();
  /**
   * Takes stock of this window's restored Claude tabs.
   *
   * NOTHING is published before every read has finished, and that is the whole
   * discipline of this function. `render` consults `dormant` at the instant it
   * runs, and `mergeDormant` is what keeps a conversation marked ended but
   * whose tab is still on screen from showing greyed. Emptying the map first
   * and filling it after the awaits made that intermediate state visible: any
   * render landing in the gap saw nothing to revive and greyed EVERY such row
   * for a frame. Putting a conversation to sleep fires three renders in a burst
   * — the state write, the tab closing, and the command's own — which is what
   * made the flicker easy to catch.
   *
   * The maps are still emptied when there is nothing to read: an unreadable
   * memento means "no restored tab", not "keep yesterday's". That clearing is
   * safe because no `await` follows it.
   */
  const refreshDormant = async (live: ReadonlyMap<string, unknown>): Promise<void> => {
    const publish = (tabs: readonly ClaudeTab[], sessions: readonly Session[]): void => {
      mementoTabs = tabs;
      dormantTabs.clear();
      for (const t of tabs) if (!dormantTabs.has(t.sessionId)) dormantTabs.set(t.sessionId, t);
      dormant.clear();
      for (const d of sessions) dormant.set(d.id, d);
    };
    const folder = workspaceFolders()[0];
    if (stateDb === undefined || folder === undefined) return publish([], []);
    const raw = await readEditorMemento(stateDb);
    if (raw === undefined) return publish([], []);
    // Known: what has a process, or an OPEN state file. An ended one does not
    // count — its restored tab makes it dormant, not closed (mergeDormant).
    const open = [...(await readSessions(dirs)).values()].filter((s) => s.endedAt === undefined).map((s) => s.id);
    const known = new Set([...live.keys(), ...open, ...dismissed]);
    const labels = new Set(claudeTabsOf(vscode.window.tabGroups.all).map((t) => t.label));
    const tabs = parseEditorMemento(raw);
    publish(tabs, [...dormantSessions(tabs, labels, known, folder)]);
  };
  // Every Claude tab of the memento, in order: what tells two tabs of one
  // title apart (claude/reveal.ts).
  let mementoTabs: readonly ClaudeTab[] = [];
  /** The tab of a session in this window, when it can be told which one it is. */
  const locateSessionTab = (id: string): { tab: vscode.Tab; pos: TabPosition } | undefined => {
    const want = dormantTabs.get(id);
    if (want === undefined) return undefined;
    const groups = vscode.window.tabGroups.all;
    const pos = locateClaudeTab(groups, want, mementoTabs);
    const tab = pos === undefined ? undefined : groups[pos.group]?.tabs[pos.index];
    return pos === undefined || tab === undefined ? undefined : { tab, pos };
  };
  /**
   * The tab of a session this window may close in the background — the
   * expiry of a temporary conversation. Stricter than `locateSessionTab`: see
   * `locateClaudeTabToClose`.
   */
  const tabToCloseOf = (id: string): vscode.Tab | undefined => {
    const want = dormantTabs.get(id);
    if (want === undefined) return undefined;
    const groups = vscode.window.tabGroups.all;
    const pos = locateClaudeTabToClose(groups, want, mementoTabs);
    return pos === undefined ? undefined : groups[pos.group]?.tabs[pos.index];
  };
  /**
   * Brings a restored tab to the front, by its position — never through the
   * Claude Code command, which opens a second tab for a conversation it has
   * not registered yet, and a BLANK one when its list does not hold the id.
   * `false` when the tab cannot be told apart.
   */
  const revealSessionTab = async (id: string): Promise<boolean> => {
    const found = locateSessionTab(id);
    return found !== undefined && (await revealTabAt(found.pos));
  };
  /** How long a fresh conversation gets to send its first hook after the tab opened. */
  const NEW_SESSION_WAIT_MS = 20_000;
  const NEW_SESSION_POLL_MS = 300;
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  /**
   * Opens a new Claude Code tab — a fresh conversation, in this window's
   * folder — and, when the click came from a folder, files the conversation
   * there as soon as its first hook names it: left unfiled, it would be a
   * temporary one. The id is only known through the spool, hence the wait.
   */
  const newSession = async (groupId: string | undefined, prompt?: string): Promise<void> => {
    const before = new Set((await readSessions(dirs)).keys());
    const since = Date.now();
    try {
      // No session id — a new conversation — and the start of a prompt when
      // one is given: Claude Code puts it in the input, unsent.
      if (prompt === undefined) await vscode.commands.executeCommand('claude-vscode.editor.open');
      else await vscode.commands.executeCommand('claude-vscode.editor.open', undefined, prompt);
    } catch {
      void vscode.window.showWarningMessage(
        vscode.l10n.t('Koh-Vibe: the Claude Code extension does not expose a command to open a conversation in this version.'),
      );
      return;
    }
    if (groupId === undefined) return;
    const folders = workspaceFolders();
    const isMine = (s: Session): boolean => s.origin === 'vscode' && s.lastEventAt >= since - 1_000 && claims(folders, s.cwd);
    while (Date.now() < since + NEW_SESSION_WAIT_MS) {
      const id = newSessionAmong(before, await readSessions(dirs), isMine);
      if (id !== undefined) {
        await runGroupAction(
          () => fileSessionCommand(groupsPath, id, groupId),
          (message) => void vscode.window.showErrorMessage(message),
        );
        await render();
        return;
      }
      await wait(NEW_SESSION_POLL_MS);
    }
    void vscode.window.showInformationMessage(
      vscode.l10n.t('Koh-Vibe: the new conversation did not show up in time — drag it into the folder yourself.'),
    );
  };
  /**
   * Whether Claude Code's session list, in this window, holds the id — i.e.
   * whether its command would resume the conversation rather than start a
   * blank one (claude/listed.ts). The hidden ids live in the editor's global
   * state, next to our own global storage.
   */
  const globalStateDb = join(dirname(context.globalStorageUri.fsPath), 'state.vscdb');
  const listed = async (id: string): Promise<boolean> => {
    const hidden = parseHiddenSessionIds(await readStateItem(globalStateDb, CLAUDE_STATE_KEY));
    return sessionListedIn(claudeRoot, listingFolder(workspaceFolders()), id, hidden);
  };
  /**
   * Whether a conversation ever got a message. Claude Code writes the
   * transcript on the first one; a session that ends without it never was a
   * conversation — it starts one for every panel it opens, and drops it
   * moments later. The hook's path first, then wherever the file was moved.
   */
  const hasTranscript = async (s: Session): Promise<boolean> =>
    (s.transcriptPath !== undefined && existsSync(s.transcriptPath)) || (await findTranscript(claudeRoot, s.id)) !== undefined;
  /**
   * Whether a folder holds the conversation, re-read from the shared file
   * every time: another window may have filed it a moment ago. A filed
   * conversation is never taken off the list but by the user's own gesture.
   */
  const filedNow = async (id: string): Promise<boolean> => isFiled(await readGroups(groupsPath), id);
  /**
   * Brings back the conversations whose process runs but whose state file is
   * gone (see claude/rescan.ts), then takes stock of the dormant tabs. Never
   * fails: the registry and the editor's memory are conveniences over the
   * hooks, and an unreadable one simply brings nothing back.
   */
  const rescan = async (): Promise<string[]> => {
    try {
      const live = await readLiveSessions(registryDir);
      const added = await rescanLiveSessions(dirs, live, Date.now(), claudeRoot, dismissed);
      // An ended row with nothing to resume — a conversation that never got a
      // message — has no business on screen (see the watcher's `hasTranscript`),
      // unless the user filed it.
      await dropEndedWithoutTranscript(dirs, hasTranscript, filedNow);
      await refreshDormant(live);
      return added;
    } catch {
      return [];
    }
  };
  await ensureDirs(dirs);
  if (migrated === 'migrated') {
    void vscode.window.showInformationMessage(
      vscode.l10n.t(
        'Koh-Vibe: the extension was renamed. Your folders and sessions were carried over; run "Install hooks" again so that Claude Code points at the new bridge.',
      ),
    );
  }

  // Read again every time the tree is about to show its empty node (see
  // SessionsTree), never cached here: the cost (one file read) is only paid
  // in the rare case where there is no session to show.
  async function checkHooksInstalled(): Promise<boolean> {
    try {
      const raw = await readFile(join(homedir(), '.claude', 'settings.json'), 'utf8');
      return countKohEntries(JSON.parse(raw)) > 0;
    } catch {
      return false;
    }
  }

  // The real wiring of drag and drop: calls updateGroups through applyDrop
  // (groups/commands.ts), never a direct write — see its documentation. An
  // explicit render follows the write so that the folder fills on screen at
  // once, without waiting for the timer (REFRESH_MS).
  async function onSessionsDropped(
    sessionIds: readonly string[],
    groupId: string | undefined,
    order: readonly string[],
  ): Promise<void> {
    await applyDrop(groupsPath, sessionIds, groupId, order);
    await render();
  }

  /**
   * Artifacts dropped on a folder of the Sessions view, or out of theirs
   * (`groupId === undefined`). The titles come from the Artifacts view when it
   * has read them; an unknown one keeps what the file already records.
   */
  async function onArtifactsDropped(slugs: readonly string[], groupId: string | undefined): Promise<void> {
    await fileArtifacts(
      slugs.map((slug) => ({ slug, title: cloud.artifactTitle(slug) ?? '' })),
      groupId,
    );
  }

  async function fileArtifacts(items: readonly { slug: string; title: string }[], groupId: string | undefined): Promise<void> {
    await runGroupAction(
      () => fileArtifactsCommand(groupsPath, items, groupId),
      () => void vscode.window.showWarningMessage(vscode.l10n.t('Koh-Vibe: could not file the artifacts.')),
    );
    await render();
  }

  /**
   * Asks which folder of the Sessions view the pages go in — a new one
   * included, so the gesture works on a view with no folder yet.
   */
  async function fileInSessionsFolder(items: { slug: string; title: string }[]): Promise<void> {
    const state = await readGroups(groupsPath);
    const create = vscode.l10n.t('New folder…');
    const picked = await vscode.window.showQuickPick(
      [
        ...state.groups.map((g) => ({ label: `$(symbol-folder) ${g.name}`, id: g.id })),
        { label: `$(new-folder) ${create}`, id: undefined },
      ],
      { placeHolder: vscode.l10n.t('Put in which Sessions folder?') },
    );
    if (picked === undefined) return;
    let groupId = picked.id;
    if (groupId === undefined) {
      const label = await vscode.window.showInputBox({ prompt: vscode.l10n.t('Folder name') });
      if (label === undefined) return;
      const id = randomUUID();
      let made = false;
      await runGroupAction(
        async () => {
          await createGroupCommand(groupsPath, label, () => id);
          made = true;
        },
        (message) => void vscode.window.showErrorMessage(message),
      );
      if (!made) return;
      groupId = id;
    }
    await fileArtifacts(items, groupId);
  }

  async function onGroupsDropped(groupIds: readonly string[], beforeId: string | undefined): Promise<void> {
    await reorderGroupsCommand(groupsPath, groupIds, beforeId);
    await render();
  }

  /**
   * The sound settings, held in a file SHARED between editors.
   *
   * They used to live in VSCode's settings, so in each editor's own —
   * the same machine announced « Chute 3 » on one side and « Funk » on the
   * other. Filing sessions into folders had already settled the question, and
   * there was no reason sound should escape it.
   *
   * Read again on every render and kept here: the chime and the settings rows
   * need it synchronously, in the middle of an already asynchronous round.
   */
  let sound: AppSettings = defaultSettings();

  function soundSettings(): SoundSettings {
    return sound;
  }

  /**
   * Flip one of the on/off settings. Nothing else moves: turning "persistent
   * sessions" off changes what the NEXT closed tab does, and the rows already
   * greyed stay where they are.
   */
  async function toggleSetting(key: SettingToggle, on: boolean): Promise<void> {
    if (sound[key] === on) return;
    sound = await writeSettings(settingsPath, settingsPatch(key, on));
    await render();
  }

  /** What this editor had of its own, and which will only be used once. */
  function legacySettings(): AppSettings {
    const config = vscode.workspace.getConfiguration('kohVibe');
    return settingsFromEditor((key) => config.get(key));
  }

  // The previous round's reference for the chime. `undefined` = first render:
  // everything would look like a transition, and the editor would chime on
  // every window opening for sessions sometimes hours old.
  let lastStatuses: Map<string, Session['status']> | undefined;

  /** What the right arrow replays, set for the duration of a sound choice. */
  const PICKING_SOUND = 'kohVibe.pickingSound';

  // These labels are compared against what the user chose: naming them once
  // stops a translation from making the question diverge from its answer.
  const NONE_LABEL = vscode.l10n.t('None');
  const INSTALL_LABEL = vscode.l10n.t('Install');
  let replay: (() => void) | undefined;

  /**
   * Picks a sound, playing it as the arrow keys move.
   *
   * `inherit` names the level above: « Global setting » for a folder,
   * « Folder sound » for a conversation. Removing it is a choice, distinct
   * from closing the list — hence the `{ sound }` return rather than a
   * string, which would conflate « none » with « cancelled ».
   */
  async function pickSound(
    title: string,
    inherit: string | undefined,
  ): Promise<{ sound: string | undefined } | undefined> {
    const sounds = await availableSounds(soundPaths);
    if (sounds.length === 0) {
      const go = await vscode.window.showInformationMessage(
        vscode.l10n.t('Koh-Vibe: no sound found on this machine.'),
        vscode.l10n.t('Install the library'),
      );
      if (go !== undefined) await vscode.commands.executeCommand('kohVibe.installSounds');
      return undefined;
    }
    const volume = soundSettings().volume;
    // `createQuickPick` and not `showQuickPick`: only the built form exposes
    // `onDidChangeActive`, hence the keyboard hover. Picking a sound without
    // hearing it forces waiting for a real switch to know what was taken.
    const picker = vscode.window.createQuickPick();
    picker.title = title;
    picker.placeholder = vscode.l10n.t('The arrow keys play each sound; → replays it');
    picker.items = [
      ...(inherit === undefined
        ? []
        : [{ label: inherit, description: vscode.l10n.t('set nothing at this level') }]),
      { label: NONE_LABEL, description: vscode.l10n.t('silence, even if the level above has a sound') },
      ...sounds.map((s) => ({ label: s.name, description: s.path })),
    ];
    const hear = (label: string | undefined): void => {
      if (label === undefined || label === inherit || label === NONE_LABEL) return;
      void playNamed(label, volume, soundPaths);
    };
    picker.onDidChangeActive((active) => hear(active[0]?.label));
    // The right arrow does not cross the API: VSCode exposes no keyboard
    // event on a quick pick list. The only path is a command bound to the
    // key, enabled by a context that is raised ONLY during this choice —
    // without which the right arrow would stop moving the cursor everywhere
    // else in the editor.
    replay = () => hear(picker.activeItems[0]?.label);
    await vscode.commands.executeCommand('setContext', PICKING_SOUND, true);
    let chosen: string | undefined;
    try {
      chosen = await new Promise<string | undefined>((resolve) => {
        picker.onDidAccept(() => resolve(picker.selectedItems[0]?.label));
        picker.onDidHide(() => resolve(undefined));
        picker.show();
      });
    } finally {
      // Whatever happens: a context left raised would make the right arrow
      // inert throughout the editor, with nothing to say why.
      replay = undefined;
      await vscode.commands.executeCommand('setContext', PICKING_SOUND, false);
      picker.dispose();
    }
    if (chosen === undefined) return undefined;
    if (chosen === inherit) return { sound: undefined };
    return { sound: chosen === NONE_LABEL ? NO_SOUND : chosen };
  }

  const tree = new SessionsTree(checkHooksInstalled, onSessionsDropped, onGroupsDropped, context.extensionPath, onArtifactsDropped);
  const footer = new FooterTree();
  const usageView = new UsageView(() => void vscode.commands.executeCommand('kohVibe.refreshUsage'));
  const status = new StatusSummary(views);
  const transcripts = new Map<string, TranscriptStats>();

  // The only way VSCode offers to colour the TEXT of a tree row. With no
  // state of its own: the colour is carried by the URI the tree puts on each
  // row, so there is nothing to resynchronise when it changes.
  context.subscriptions.push(
    vscode.window.registerFileDecorationProvider({
      provideFileDecoration(uri) {
        const color = decorationColorOf(uri);
        return color === undefined ? undefined : { color: new vscode.ThemeColor(color) };
      },
    }),
  );

  const view = views.createTreeView('kohVibe.sessions', {
    treeDataProvider: tree,
    dragAndDropController: tree,
  });
  // A separate view, below the first one in the same container: VSCode offers
  // no way to pin a row at the bottom of a tree, and anything put there used
  // to scroll along with the conversations.
  const closedTree = new ClosedTree();
  // What runs that no single conversation accounts for: the MCP servers of
  // every session, shown once here rather than repeated under each, and the
  // processes nothing carries any more. Its own view, between the
  // conversations and the usage.
  const processesTree = new ProcessesTree();
  const processesView = views.createTreeView('kohVibe.processes', { treeDataProvider: processesTree });
  // Routines and artifacts live on claude.ai: their views, feeds and commands
  // are wired in their own module, which hands back the one call the render
  // loop makes (ui/cloud-views.ts).
  const cloud = registerCloudViews(context, home, () => render(), fileInSessionsFolder, views);
  // The rows a click is bringing back: both trees draw them spinning, and
  // the render loop below settles them once the conversation is open again.
  const reopening = new Reopening((ids) => {
    tree.setReopening(ids);
    closedTree.setReopening(ids);
  });
  /**
   * Brings an ended conversation back — a greyed row or a closed entry — and
   * shows the wait on its row. The three-way decision (terminal / editor tab /
   * explain) is not made here: reopenClosedSession (closed/reopen.ts) owns it,
   * and is tested directly — see focus/acknowledge.ts for the same reasoning.
   * The wait is shown only when something is on its way: an explanation or a
   * failed request leaves nothing to wait for.
   */
  async function bringBack(entry: ClosedEntry): Promise<void> {
    reopening.start(entry.id);
    const outcome = await reopenClosedSession(entry, (e) => broker.requestReopen(e));
    if (outcome === 'explain' || outcome === 'failed') reopening.stop(entry.id);
  }
  const settingsView = views.createTreeView('kohVibe.settings', { treeDataProvider: footer });
  // The editor's tab bar: the editor's own setting, read where it lives and
  // followed when changed from anywhere — settings/tabs.ts.
  const editorConfig = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('workbench.editor');
  const showTabs = (): TabsMode => parseTabsMode(editorConfig().get('showTabs'));
  footer.setTabs(showTabs());
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('workbench.editor.showTabs')) footer.setTabs(showTabs());
    }),
  );
  context.subscriptions.push(
    footer,
    closedTree,
    // Four views stacked in the container: the sessions, « Recently closed »
    // (only when sessions are not persistent), the usage, then the settings.
    // The order comes from package.json, not from here.
    views.createTreeView('kohVibe.closed', { treeDataProvider: closedTree }),
    processesView,
    views.registerWebviewViewProvider('kohVibe.usage', usageView),
    settingsView,
    // The checkbox itself; the rest of the row goes through the command.
    settingsView.onDidChangeCheckboxState((e) => {
      for (const [node, state] of e.items) {
        if (node.kind === 'toggle') void toggleSetting(node.key, state === vscode.TreeItemCheckboxState.Checked);
      }
    }),
  );

  // Set once: neither the version nor the commit changes while the window
  // lives — a reinstalled package is only seen on reload, and that is exactly
  // what this line is here to report.
  view.description = versionLabel(await readBuildStamp(context.extensionPath));

  // One warning per cause, never one per tick (the timer runs every
  // REFRESH_MS): the same precedent as `warnedMissingCommand` in FocusBroker.
  let transcriptFailureWarned = false;
  let renderFailureWarned = false;
  let drainFailureWarned = false;
  // Reentrancy guard factored out (ReentrantGuard): render() is triggered by
  // three independent sources (the timer, the watcher, the refresh command),
  // which can overlap if a render is slow — the same pattern as
  // SpoolWatcher.tick() and FocusBroker.tick().
  const renderGuard = new ReentrantGuard(GUARD_TIMEOUT_MS);

  // Which commands are running for a subagent, fed by the drain below. Per
  // window and never persisted: it describes this instant, and a claim read
  // back from disk would mark the wrong process.
  const agents = new AgentIndex();
  // The conversations the last render displayed. Read by `orphanRoots` and by
  // the Processes view, which names the conversation each server belongs to.
  let lastShown: ReadonlyMap<string, Session> = new Map();
  // What the last scan found, kept for the commands: they act on a click and
  // must not launch a scan of their own to know what the row they were given
  // stands for.
  let lastProcesses: ReadonlyMap<string, SessionProcess[]> = new Map();
  // The table of the last scan, kept for the one thing the per-session map
  // cannot answer: the descendants of an orphan, which belong to no session by
  // definition and so appear in no list above.
  let lastTable: ProcTable = tableOf([]);
  let lastOrphans: readonly Orphan[] = [];
  /**
   * What each live session is running right now (process/*), or nothing at all
   * while the view is hidden.
   *
   * The guard is the whole reason this is a function and not two lines in the
   * render: a `ps` of the machine costs some 40 ms, and the loop runs every
   * REFRESH_MS for as long as the editor is open. Paying it behind a collapsed
   * panel would be paying it for a list nobody can see — the same bargain
   * `revealActiveSession` already makes.
   */
  const scanProcesses = async (): Promise<ReadonlyMap<string, SessionProcess[]>> => {
    if (!view.visible && !processesView.visible) {
      lastProcesses = new Map();
      lastTable = tableOf([]);
      lastOrphans = [];
      return lastProcesses;
    }
    lastTable = await snapshot();
    agents.prune(Date.now());
    const live = await readLiveSessions(registryDir);
    lastProcesses = withAgents(processesBySession(lastTable, live), agents);
    // The orphan hunt costs a second reading — one `lsof` over a handful of
    // candidates — and only the Processes view shows its result. It is skipped
    // whenever that view is closed, exactly as the whole scan is skipped when
    // both are.
    const adrift = processesView.visible ? await findOrphans(lastTable, orphanRoots()) : [];
    // What a running conversation detached goes back under it; the rest is
    // what the « No session » list is for (process/orphans.ts).
    const claimed = reattachDetached(lastProcesses, adrift, (id) => live.has(id));
    lastProcesses = claimed.processes;
    lastOrphans = claimed.adrift;
    return lastProcesses;
  };

  /**
   * Where a lost process has to be working for us to claim it: the folders this
   * window has open, and the working directory of every conversation on the
   * list.
   *
   * Never a hard-coded root. What makes a listed process recognisably the
   * user's own is that it works inside something they are working on, and the
   * dashboard already knows what that is. With no root at all — an editor
   * opened on no folder, no session yet — nothing is listed, rather than the
   * three hundred daemons of a running system.
   */
  const orphanRoots = (): string[] => {
    const roots = new Set(workspaceFolders());
    for (const session of lastShown.values()) roots.add(session.cwd);
    return [...roots];
  };

  /**
   * The process a context-menu row stands for, taken from the list the row was
   * rendered from.
   *
   * `undefined` whenever the row is not a process one, or names a process that
   * has since exited: the table is a snapshot and the click comes later, which
   * is the ordinary race, not an error to report.
   *
   * Comes with the session's whole list, which is what `killPlan` needs to
   * know the descendants that go with the row.
   */
  const processAt = (node: unknown): { proc: SessionProcess; among: SessionProcess[] } | undefined => {
    const target = processOfNode(node);
    if (target === undefined) return undefined;
    const among = lastProcesses.get(target.sessionId) ?? [];
    const proc = among.find((p) => p.pid === target.pid);
    return proc === undefined ? undefined : { proc, among };
  };

  /**
   * The same, for an orphan row of the Processes view.
   *
   * Its subtree is built here rather than looked up: no session carries this
   * process, so no list holds it and its children. Classified from the raw
   * table like any other, which files it as `work` — it is not, and cannot be,
   * anyone's MCP server.
   */
  const orphanAt = (node: unknown): { proc: SessionProcess; among: SessionProcess[] } | undefined => {
    const pid = orphanOfNode(node);
    if (pid === undefined) return undefined;
    const among = subtreeOf(lastTable, pid);
    const proc = among.find((p) => p.pid === pid);
    return proc === undefined ? undefined : { proc, among };
  };

  async function render(): Promise<void> {
    return renderGuard.run(
      async () => {
        // Read again on every render, like the state of the sessions: one
        // small file, and the bridge rewrites it on every Claude Code message.
        // Caching it would show a stale percentage — the mistake this project
        // has already paid for three times.
        // Queries the API at most every REFRESH_AFTER_MS, whatever the number
        // of windows: the reading is cached in a shared file, and this render
        // only reads the freshest of the two.
        void refreshFromApi(home, false);
        usageView.setUsage(await readUsage(home));
        // The cloud views read their shared caches — and ask claude.ai, at
        // their own pace, only while they are open.
        await cloud.render();
        sound = await readSettings(settingsPath);
        footer.setSound(sound);
        footer.setToggles({
          persistent: sound.persistent,
          expireTemporary: sound.expireTemporary,
          animate: sound.animate,
        });
        tree.setAnimate(sound.animate);
        footer.setLibrary(await installedCount(librarySoundsDir(home)));
        const map = await withTokens(await readSessions(dirs), transcripts, () => {
          if (transcriptFailureWarned) return;
          transcriptFailureWarned = true;
          void vscode.window.showWarningMessage(
            vscode.l10n.t(
              'Koh-Vibe: a transcript could not be read — this session is shown without its counters.',
            ),
          );
        });
        // The cache follows the list: a conversation that ended, or was removed,
        // must not keep its counters in memory for the life of the window.
        // Pruned AFTER withTokens — `archive` (below) has already read the
        // title it needed before the state file disappeared. The one and only
        // cleanup path: the watcher's callback, below, does not repeat it.
        for (const id of transcripts.keys()) if (!map.has(id)) transcripts.delete(id);
        // What the tab bar shows and the spool does not: this window's dormant
        // tabs — over an ended row, never over an open one (mergeDormant).
        mergeDormant(map, dormant.values());
        // A conversation leaving the list while its process still runs comes
        // back a few seconds later (store/vanish.ts).
        vanish.observe(openSessions(map).keys());
        // Hidden ones stay out of everything the user sees — and in everything
        // that reasons about what is alive (the closed view, the rescan).
        const shown = visibleSessions(map);
        // Re-read on every render, never cached: shared file, another window
        // may have closed a conversation between two rounds. `readClosed` never
        // fails (absent or unreadable means "empty list"). Both, and in this
        // order: the closed view hides an entry whose conversation is back in
        // the list, so it needs the shown ids as much as the list itself.
        const closed = await readClosed(closedPath);
        closedTree.setClosed(closed.closed);
        closedTree.setLive(shown.keys());
        // An open row — ended no more — is what a reopen was waiting for.
        reopening.settle([...shown.values()].filter((s) => s.endedAt === undefined).map((s) => s.id));
        // Read again on every render, never cached: a shared file (§3),
        // another window or another editor may have changed it between two
        // rounds. `readGroups` never fails (an absent or unreadable file
        // means « empty filing », see groups/store.ts): no `*FailureWarned`
        // guard is needed here.
        const groups = await readGroups(groupsPath);
        // Temporary conversations — filed nowhere — leave after a day without
        // activity (store/temporary.ts), when the setting says so. An ended one
        // is removed for good; an open one leaves with its tab, or stays.
        // Read over `map`, hidden rows included: the ones the old rule hid
        // still have a tab to close.
        if (sound.expireTemporary) {
          const filed = (id: string): boolean => isFiled(groups, id);
          const expiry = temporaryToExpire(map.values(), filed, (id) => tabToCloseOf(id) !== undefined, Date.now());
          for (const s of expiry.remove) {
            await removeSession(dirs, s.id);
            shown.delete(s.id);
          }
          for (const s of expiry.close) {
            // Located again at the moment of closing: a tab may have moved, or
            // gone, while the ended rows were being removed.
            const tab = tabToCloseOf(s.id);
            if (tab === undefined || !(await vscode.window.tabGroups.close(tab))) continue;
            // What the trash does once its tab is closed (`closeSessionHere`):
            // filed under « recently closed », then removed for good.
            await archive(s);
            dormant.delete(s.id);
            dismissed.add(s.id);
            await removeSession(dirs, s.id);
            shown.delete(s.id);
          }
        }
        // The chime before the display: `shouldChime` compares the previous
        // round's state to the new one, and `lastStatuses` has to move
        // forward on EVERY render, even a silent one — otherwise the
        // comparison would run against an increasingly stale state, and a
        // switch would eventually chime twice.
        const statuses = statusesOf(shown);
        const changed = chimeFor(lastStatuses, statuses);
        if (changed !== undefined) {
          const global = changed.event === 'waiting' ? sound.waiting : sound.done;
          // The conversation's own sound wins, then its folder's, then the
          // global setting — see `soundFor`.
          void playNamed(soundFor(groups, changed.sessionId, changed.event, global), sound.volume, soundPaths);
        }
        lastStatuses = statuses;
        // Only while there is nothing to show — the sole case where the hooks
        // row is displayed (I5): the row must notice an installation made
        // while the window is open, and nothing but this loop can observe it
        // (see SessionsTree.setHooksInstalled). The cost is one small file
        // read per tick, paid only on an empty dashboard.
        if (shown.size === 0) tree.setHooksInstalled(await checkHooksInstalled());
        // Set before the scan: `orphanRoots` reads it to know which projects
        // are ours, and a scan running on the previous tick's list would miss
        // a conversation opened since.
        lastShown = shown;
        const processes = await scanProcesses();
        tree.setProcesses(processes);
        processesTree.setProcesses(processes, shown);
        processesTree.setOrphans(lastOrphans);
        tree.setSessions(shown);
        tree.setGroups(groups);
        // The live titles of the pages filed in folders, when the Artifacts
        // view has read them — the recorded ones stand in otherwise.
        tree.setArtifactTitles(
          new Map(
            Object.keys(groups.artifacts).flatMap((slug) => {
              const title = cloud.artifactTitle(slug);
              return title === undefined ? [] : [[slug, title] as const];
            }),
          ),
        );
        // The status bar counts what runs: an ended or dormant row is a
        // conversation to come back to, not a session at work.
        status.update(openSessions(shown));
      },
      () => {
        // Generic safety net: whatever the cause left outside the per-session
        // isolation above, this render fails alone — never the following ones.
        // The timer, the watcher and the refresh command all retrigger
        // render() independently of this failure.
        if (renderFailureWarned) return;
        renderFailureWarned = true;
        void vscode.window.showWarningMessage(
          vscode.l10n.t('Koh-Vibe: rendering the dashboard failed — it will be retried.'),
        );
      },
    );
  }

  /**
   * Refresh, in full: the registry, then the screen — under the loading
   * indicator for the whole of it, and never shorter than MIN_BUSY_MS. This
   * is what the button, the startup passes and the vanish watch all run.
   */
  const refreshAll = (): Promise<string[]> =>
    showBusy<string[]>(async () => {
      const added = await rescan();
      await render();
      return added;
    }, busy);

  const vanish = new VanishWatch(
    () => void refreshAll(),
    (fire) => {
      const timer = setTimeout(fire, RESCAN_AFTER_VANISH_MS);
      return () => clearTimeout(timer);
    },
  );

  /**
   * The closed-conversation history. `s` is read straight off disk: `title`,
   * and `branch` for anything but a worktree path, are never written to
   * `sessions/<id>.json` — `withTokens` (transcript/tokens.ts) only ever
   * attaches them to the in-memory Map that `render()` holds here, in
   * `transcripts`. That Map is still empty when the drain archives the
   * `SessionEnd`s of the reload that started this window, so `closedSource`
   * reads the transcript itself, on from where the Map stopped.
   *
   * Shared by the drain (a natural `SessionEnd`) and, from the next task on, by
   * the trash: two divergent archiving paths would silently lose the title on
   * one of them.
   */
  const archive = async (s: Session): Promise<void> => {
    // A conversation that never got a message has nothing to come back to.
    if (!(await hasTranscript(s))) return;
    const source = await closedSource(s, transcripts.get(s.id), readTranscript);
    return rememberClosed(closedPath, toClosedEntry(source, Date.now())).then(() => undefined);
  };

  /** The row of a tab just closed: gone for good, and never back through the memento. */
  const remove = async (id: string): Promise<void> => {
    dormant.delete(id);
    // Marked BEFORE the file goes, and for every row rather than the dormant
    // ones alone: a removed file is exactly what the rescan brings back, and
    // the tab this removal has just closed is itself what starts one — its
    // process is still registered, and still alive, for a moment or for good.
    dismissed.add(id);
    await removeSession(dirs, id);
    await render();
  };

  const forget = async (id: string): Promise<void> => {
    // Three kinds of row, three ways out. An open one is hidden, not removed:
    // a removed file is exactly what the rescan brings back. An ended one is
    // removed for good — nothing runs behind it. A dormant tab has no file
    // at all: it leaves this window's memory, and stays out. The folder
    // assignment is kept either way: a conversation that comes back comes
    // back where it was filed.
    const wasDormant = dormant.delete(id);
    if (wasDormant) dismissed.add(id);
    const s = await readSession(dirs, id);
    if (s !== undefined) {
      // A dormant row over an ended file: the file goes with it.
      if (s.endedAt !== undefined) {
        // Same reason as `remove`: nothing but this mark keeps the rescan
        // from writing the file back the moment it is gone.
        dismissed.add(id);
        await removeSession(dirs, id);
      } else if (!wasDormant) await hideSession(dirs, id);
    }
    await render();
  };

  /**
   * The session as its ROW shows it — that is the one that was clicked.
   *
   * Not the raw state file: the view goes through `mergeDormant`, which wakes
   * a conversation marked ended whose tab the editor has restored. Reading
   * the file directly made the gesture diverge from the row — after an IDE
   * restart, the row showed awake and the moon, seeing an end, left without a
   * word. `shownSession` is that rule, and it now has a single home
   * (claude/dormant.ts).
   */
  const readForClose = async (i: string): Promise<Session | undefined> =>
    shownSession(await readSession(dirs, i), dormant.get(i));

  /**
   * Closing the tab itself — the one step the trash and the moon share, and
   * the only one. What follows differs entirely (close/close.ts), which is why
   * this sits apart rather than being written twice.
   */
  const closeTabHere = (i: string): Promise<CloseOutcome> =>
    closeSessionTab(i, {
      ...vscodeTabs(),
      // A tab this window can tell apart is closed directly. The
      // reveal-then-close road is for the others — and never for a
      // dormant tab: the command would open a second, or a blank, one.
      locate: (sessionId) => locateSessionTab(sessionId)?.tab,
      reveal: async (sessionId) => {
        if (dormant.has(sessionId)) throw new Error('restored tab not found');
        await vscode.commands.executeCommand('claude-vscode.editor.open', sessionId);
      },
    });

  const broker = new FocusBroker(
    dirs,
    {
      closeHere: (id) =>
        closeSessionHere(id, { read: readForClose, closeTab: closeTabHere, archive, forget, remove }),
      sleepHere: (id) =>
        sleepSessionHere(id, {
          read: readForClose,
          closeTab: closeTabHere,
          // Written, not hidden: the greyed row has to survive this window
          // closing. A dormant tab has no state file at all — writing one is
          // what keeps its row on the list once its tab is gone.
          markEnded: async (s, at) => {
            await writeSession(dirs, { ...s, endedAt: at });
            dormant.delete(s.id);
            await render();
          },
          now: Date.now,
        }),
      forget,
    },
    listed,
    (sessionId) => openedHere.opening(sessionId, Date.now()),
    hasTranscript,
  );

  const watcher = new SpoolWatcher(
    dirs,
    (result) => {
      // Every tool call this pass drained, before it is forgotten: the files
      // are already unlinked, and this is the only place the agent behind a
      // command is ever visible (process/agents.ts).
      for (const call of result.toolCalls) agents.note(call);
      // Same reason: a publish is only ever seen here, once.
      if (result.published.length > 0) void cloud.filePublished(result.published).then(() => render());
      void render();
    },
    () => {
      if (drainFailureWarned) return;
      drainFailureWarned = true;
      void vscode.window.showWarningMessage(
        vscode.l10n.t('Koh-Vibe: reading the events failed — it will be retried.'),
      );
    },
    Date.now,
    // The closed-conversation history. Errors are NOT swallowed here: `drain`
    // relies on the rejection to leave the event in place and retry it.
    archive,
    // What `SessionEnd` does to the row, per the setting as last read.
    () => (sound.persistent ? 'keep' : 'remove'),
    hasTranscript,
    filedNow,
  );
  watcher.start();
  broker.start();

  function workspaceFolders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  }

  // Acknowledges the ended sessions when the view becomes visible in this
  // window — but only the ones this window claims (spec §5).
  // acknowledgeVisibleSessions is tested directly (test/acknowledge.test.ts):
  // the call site itself, not only the pure primitive it uses.
  const onVisible = view.onDidChangeVisibility(async (e) => {
    if (!e.visible) return;
    await acknowledgeVisibleSessions(dirs, workspaceFolders());
  });

  const ticker = setInterval(() => void render(), REFRESH_MS);
  const lateRescan = setTimeout(() => void refreshAll(), RESCAN_LATE_MS);
  // A Claude tab opened or closed changes the dormant set of this window: take
  // stock again, but only when the count of Claude tabs moved — the event fires
  // on every tab switch, and reading the editor's memory is not free.
  let claudeTabCount = claudeTabsOf(vscode.window.tabGroups.all).length;
  const onTabs = vscode.window.tabGroups.onDidChangeTabs(() => {
    const count = claudeTabsOf(vscode.window.tabGroups.all).length;
    if (count === claudeTabCount) return;
    claudeTabCount = count;
    void rescan().then(() => render());
  });

  /**
   * The tabs THIS window itself made open, caught on the fly.
   *
   * The editor's memento is the only table that links a tab to its
   * conversation, but it is persisted state: it does not know a tab that was
   * just reopened, neither by its position nor by its title. After a restart
   * it knows them all — hence a focus that worked on restart and never on a
   * reopening.
   *
   * What is kept here has the same shape as a memento entry, and simply comes
   * BEFORE it: `sessionOfClaudeTab` checks either way that the position still
   * carries a Claude tab of that title, and otherwise falls back to a title
   * that belongs to only one conversation. A stale entry — the title changes
   * when the conversation gains one — therefore never names the wrong tab: it
   * simply stops matching.
   */
  const openedHere = new OpenedHere();
  let lastRevealed: string | undefined;
  /**
   * The reverse gesture of clicking a row: the tab the user just chose points
   * to its conversation on the dashboard.
   *
   * `select` without `focus`: the cursor must stay where one is typing.
   * Showing where one is is the whole point; stealing the keyboard on every
   * tab change is not.
   *
   * Nothing happens when the active tab is not a conversation, nor when the
   * memento — the only table that links a tab to its session — does not yet
   * know how to name it: better to select nothing than the wrong row.
   */
  const revealActiveSession = (): void => {
    // A hidden view has nothing to show, and `reveal` would unfold it.
    if (!view.visible) return;
    const groups = vscode.window.tabGroups.all;
    const group = groups.indexOf(vscode.window.tabGroups.activeTabGroup);
    const current = vscode.window.tabGroups.activeTabGroup.activeTab;
    const index = current === undefined ? -1 : vscode.window.tabGroups.activeTabGroup.tabs.indexOf(current);
    // What was opened by this window itself first, the memento next —
    // deduplicated by session, so that a fresh entry replaces its own rather
    // than competing with it and creating a false ambiguity.
    const learned = openedHere.entries();
    const learnedIds = new Set(learned.map((e) => e.sessionId));
    const tabs = [...learned, ...mementoTabs.filter((m) => !learnedIds.has(m.sessionId))];
    const at = group < 0 || index < 0 ? undefined : { group, index };
    const resolved = at === undefined ? undefined : sessionOfClaudeTab(tabs, groups, at);
    // `undefined` as soon as the active tab is not a conversation: this is
    // what leaves the wait open for as long as the requested panel takes to
    // appear.
    const active =
      at !== undefined && current !== undefined && isClaudeTabAt(groups, at)
        ? { title: current.label, group, index }
        : undefined;
    const id = openedHere.observe(resolved, active, Date.now());
    if (id === undefined) {
      // Start over: coming back to the tab after a detour through a file must
      // re-select its row, even if nothing moved in between.
      lastRevealed = undefined;
      return;
    }
    if (id === lastRevealed) return;
    const node = tree.nodeFor(id);
    if (node === undefined) return;
    lastRevealed = id;
    void view.reveal(node, { select: true, focus: false }).then(undefined, () => undefined);
  };
  const onActiveTab = vscode.window.tabGroups.onDidChangeTabs(revealActiveSession);
  // Changing editor group changes the active tab without any tab itself
  // changing: both events are necessary.
  const onActiveGroup = vscode.window.tabGroups.onDidChangeTabGroups(revealActiveSession);
  // And the view that opens: whatever was active before it became visible
  // triggered no event.
  const onViewVisible = view.onDidChangeVisibility(() => revealActiveSession());

  /**
   * A click on a conversation: a restored tab brought to the front, an ended
   * one brought back, a live one acknowledged and focused. Takes the session
   * as the list shows it — a restored tab is only known to this window.
   */
  const focusSession = (s: Session): void => {
    // A restored tab is right there in the tab bar: bring it to the front.
    // Only when it cannot be told apart does the Claude Code command take
    // over — which, at worst, resumes the conversation in a second tab.
    if (s.dormant === true) {
      void revealSessionTab(s.id)
        .then((done) => {
          if (done) return;
          // Never the Claude Code command here: it would open the
          // conversation a second time, or a blank one.
          void vscode.window.showInformationMessage(
            vscode.l10n.t('Koh-Vibe: « {0} » is a restored tab this window cannot tell apart — click it in the tab bar.', sessionLabel(s)),
          );
        })
        .catch(() => undefined);
      return;
    }
    // An ended conversation is brought back, not focused: the same three-way
    // decision the closed history used (closed/reopen.ts) — a tab in the
    // window that holds the project, a terminal, or an explanation.
    if (s.endedAt !== undefined) {
      const endedAt = s.endedAt;
      void hasTranscript(s).then((has) => {
        if (has) return bringBack(toClosedEntry(s, endedAt));
        // Nothing to resume: the row should not even be here (rescan drops such rows)
        // — unless a folder holds it, and then it stays where it was put.
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Koh-Vibe: « {0} » never got a message — nothing to resume.', sessionLabel(s)),
        );
        return filedNow(s.id).then((filed) => (filed ? undefined : remove(s.id)));
      });
      return;
    }
    // The click acknowledges unconditionally (spec §5: « click on the
    // session »), independent of claims() — which only governs the passive
    // acknowledgement of acknowledgeVisibleSessions, above.
    // acknowledgeClickedSession is tested directly, like its twin.
    void acknowledgeClickedSession(dirs, s).catch(() => undefined);
    void broker.request(s).catch(() => undefined);
  };

  // Absolute path: the terminal launched by the two commands below can have
  // any current directory, the script does not depend on it.
  const installScript = join(context.extensionPath, 'scripts', 'install-hooks.cjs');

  context.subscriptions.push(
    view,
    tree,
    onVisible,
    status,
    { dispose: () => watcher.stop() },
    { dispose: () => broker.stop() },
    { dispose: () => clearInterval(ticker) },
    { dispose: () => clearTimeout(lateRescan) },
    { dispose: () => vanish.dispose() },
    { dispose: () => reopening.dispose() },
    onTabs,
    onActiveTab,
    onActiveGroup,
    onViewVisible,
    // Refresh does two things: it brings back every live conversation the
    // spool has lost, then renders. It says so only when it found something —
    // a refresh that changes nothing has nothing to announce.
    vscode.commands.registerCommand('kohVibe.refresh', async () => {
      // Refresh is the gesture that says "bring back whatever still runs" —
      // including a row removed by mistake. It is the only way out of
      // `dismissed` short of reloading the window, so it clears it: every
      // other rescan (the tab count, the vanish watch, the late pass) must
      // keep honouring a removal the user meant.
      dismissed.clear();
      const added = await refreshAll();
      if (added.length === 0) return;
      void vscode.window.showInformationMessage(
        added.length === 1
          ? vscode.l10n.t('Koh-Vibe: one conversation found again')
          : vscode.l10n.t('Koh-Vibe: {0} conversations found again', added.length),
      );
    }),
    // The spinning icon shown in place of Refresh while a rescan runs. A
    // command because a title button has to be one; it does nothing on
    // purpose, and package.json keeps it disabled.
    vscode.commands.registerCommand('kohVibe.rescanning', () => undefined),
    vscode.commands.registerCommand('kohVibe.focusSession', (s: Session) => focusSession(s)),
    // Koh-Vibe 2's click: the id alone, resolved here as this window shows the
    // conversation — a tab restored at reload is dormant in memory only, and
    // read from disk it looked closed: resuming it opened a blank one.
    vscode.commands.registerCommand('kohVibe.focusSessionById', async (id: unknown) => {
      if (typeof id !== 'string') return;
      const s = lastShown.get(id) ?? dormant.get(id) ?? (await readSession(dirs, id));
      if (s !== undefined) focusSession(s);
    }),
    // « Mark as unread » (19/11): its dot green again, as if it had just
    // finished — through the spool like an acknowledgement, so every window
    // agrees. The reducer only takes it for a conversation at rest.
    vscode.commands.registerCommand('kohVibe.markUnread', async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      const s = lastShown.get(id) ?? dormant.get(id) ?? (await readSession(dirs, id));
      if (s === undefined) return;
      await appendLocalEvent(dirs, { event: 'Unread', sessionId: s.id, cwd: s.cwd });
    }),
    /**
     * The moon: closes the tab and leaves the conversation on the dashboard.
     *
     * The confirmation is the trash's, word for word in intent, because the
     * act underneath is the same one: closing a tab ends the conversation
     * behind it (close/close.ts). What the moon promises is about the ROW, not
     * about the agent — it stays in its folder, greyed, and a click reopens
     * it. Promising more would be a lie the first time someone put a working
     * conversation to sleep and found it stopped.
     */
    vscode.commands.registerCommand('kohVibe.sleepSession', async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      const s = await readForClose(id);
      // Already asleep, or gone: the menu should not even have offered this.
      if (s === undefined || s.endedAt !== undefined) return;
      if (
        needsConfirmation(s.status) &&
        (await vscode.window.showWarningMessage(
          vscode.l10n.t(
            'Put « {0} » to sleep? This conversation is still active — closing its tab ends it.',
            sessionLabel(s),
          ),
          { modal: true },
          vscode.l10n.t('Put to sleep'),
        )) === undefined
      ) {
        return;
      }
      await broker.requestSleep(s).catch(() => {
        void vscode.window.showErrorMessage(
          vscode.l10n.t('Koh-Vibe: could not put « {0} » to sleep.', sessionLabel(s)),
        );
      });
    }),
    /**
     * The trash on a live conversation. The three-part decision — nothing to
     * close, ask first, route — belongs to requestCloseSession (close/close.ts)
     * and is tested there, for the same reason reopenClosedSession was pulled
     * out of this file: a composition point living directly in extension.ts has
     * no automated coverage.
     */
    vscode.commands.registerCommand('kohVibe.closeSession', async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      // A dormant tab is closable too — first: over an ended file, the tab
      // is the thing to close, and the file goes with it (`remove`).
      const s = dormant.get(id) ?? (await readSession(dirs, id));
      // Already gone from the spool: nothing to close, and nothing to remove.
      if (s === undefined) return;
      // The ended case is no longer decided here: `requestCloseSession` archives
      // then forgets it, so the rule lives with its twin and is tested with it.
      await requestCloseSession(s, {
        confirm: async (target) =>
          (await vscode.window.showWarningMessage(
            vscode.l10n.t(
              'Close « {0} »? This conversation is still active — closing its tab ends it.',
              sessionLabel(target),
            ),
            { modal: true },
            vscode.l10n.t('Close'),
          )) !== undefined,
        route: (target) => broker.requestClose(target),
        archive,
        forget,
      }).catch(() => {
        // Surfaced, never swallowed: the click would otherwise do and say
        // nothing at all. Same precedent as reopenClosedSession (closed/
        // reopen.ts), where a silently swallowed failure left a section whose
        // only gesture IS that click doing nothing.
        void vscode.window.showErrorMessage(
          vscode.l10n.t('Koh-Vibe: could not close « {0} ».', sessionLabel(s)),
        );
      });
    }),
    vscode.commands.registerCommand('kohVibe.installHooks', () => {
      const terminal = vscode.window.createTerminal('Koh-Vibe');
      terminal.sendText(`node "${installScript}"`);
      terminal.show();
      // Offered here, once, and never forced: this is the moment of
      // installing, hence the moment the question makes sense. `void` — the
      // question must not delay the installation itself.
      void vscode.commands.executeCommand('kohVibe.offerSounds');
    }),
    vscode.commands.registerCommand('kohVibe.offerSounds', async () => {
      // Nothing to offer if the library is already in place: a question with
      // no object is noise.
      if ((await installedCount(librarySoundsDir(home))) > 0) return;
      const go = await vscode.window.showInformationMessage(
        vscode.l10n.t(
          'Koh-Vibe can install {0} short interface sounds ({1}, {2}).',
          LIBRARY.count,
          LIBRARY.name,
          LIBRARY.license,
        ),
        INSTALL_LABEL,
        vscode.l10n.t('Later'),
      );
      if (go === INSTALL_LABEL) await vscode.commands.executeCommand('kohVibe.installSounds');
    }),
    vscode.commands.registerCommand('kohVibe.uninstallHooks', () => {
      const terminal = vscode.window.createTerminal('Koh-Vibe');
      terminal.sendText(`node "${installScript}" --uninstall`);
      terminal.show();
    }),
    // The three folder commands share the same net: runGroupAction
    // (groups/commands.ts) turns everything the decision throws — in
    // particular the empty name, which createGroup/renameGroup deliberately
    // reject — into a displayed message, never into an unhandled stack trace.
    vscode.commands.registerCommand('kohVibe.newSession', () => newSession(undefined)),
    vscode.commands.registerCommand('kohVibe.newSessionInGroup', (node: unknown) => newSession(groupIdOfNode(node))),
    // A folder's rules (groups/rules.ts): added by a conversation opened for
    // it — filed in the folder, the skill named — or written by hand.
    vscode.commands.registerCommand('kohVibe.addFolderRule', async (node: unknown) => {
      const id = groupIdOfNode(node);
      const group = id === undefined ? undefined : (await readGroups(groupsPath)).groups.find((g) => g.id === id);
      if (group !== undefined) await newSession(group.id, addRulePrompt(group.name, group.id));
    }),
    vscode.commands.registerCommand('kohVibe.openFolderRules', async (node: unknown) => {
      const id = groupIdOfNode(node);
      const group = id === undefined ? undefined : (await readGroups(groupsPath)).groups.find((g) => g.id === id);
      if (group === undefined) return;
      try {
        const path = await ensureRulesFile(home, group.id, group.name);
        await vscode.window.showTextDocument(vscode.Uri.file(path));
      } catch {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: could not open the rules of « {0} ».', group.name));
      }
    }),
    // A search over everything the Sessions view lists, its folders' artifacts,
    // and the recently closed conversations. A tree view has no text field of
    // its own: the quick pick is the search box VSCode offers.
    vscode.commands.registerCommand('kohVibe.searchSessions', async () => {
      const items = searchItems({
        sessions: tree.listedSessions(),
        folderOf: (id) => tree.folderOf(id),
        artifacts: tree.filedArtifacts(),
        closed: closedTree.shownEntries(),
      });
      const picked = await vscode.window.showQuickPick<SearchItem>(items, {
        placeHolder: vscode.l10n.t('Search a conversation, a folder, a project…'),
        matchOnDescription: true,
        matchOnDetail: true,
      });
      const target = picked?.target;
      if (target === undefined) return;
      if (target.kind === 'closed') {
        await bringBack(target.entry);
        return;
      }
      const node = target.kind === 'session' ? tree.nodeFor(target.session.id) : tree.artifactNodeFor(target.slug);
      // The row is shown and selected first, so the eye lands where the
      // result lives — then it opens, as a click on it would.
      if (node !== undefined) await view.reveal(node, { select: true, focus: false, expand: true }).then(undefined, () => undefined);
      if (target.kind === 'session') await vscode.commands.executeCommand('kohVibe.focusSession', target.session);
      else void vscode.env.openExternal(vscode.Uri.parse(artifactUrl(target.slug)));
    }),
    vscode.commands.registerCommand('kohVibe.unfileFolderArtifact', async (node: unknown) => {
      const filed = folderArtifactOfNode(node);
      if (filed === undefined) return;
      await fileArtifacts([{ slug: filed.slug, title: '' }], undefined);
    }),
    vscode.commands.registerCommand('kohVibe.newGroup', async () => {
      const label = await vscode.window.showInputBox({
        prompt: vscode.l10n.t('Folder name'),
        placeHolder: vscode.l10n.t('Personal'),
      });
      await runGroupAction(
        () => createGroupCommand(groupsPath, label, () => randomUUID()),
        (message) => void vscode.window.showErrorMessage(message),
      );
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.renameGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id === undefined) return;
      const label = await vscode.window.showInputBox({ prompt: vscode.l10n.t('New folder name') });
      await runGroupAction(
        () => renameGroupCommand(groupsPath, id, label),
        (message) => void vscode.window.showErrorMessage(message),
      );
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.refreshUsage', async () => {
      // `force`: without it this button would wait for the deadline like an
      // ordinary render, and would refresh nothing.
      const reading = await refreshFromApi(home, true);
      await render();
      if (reading === undefined) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t(
            'Koh-Vibe: usage unavailable — Anthropic unreachable, or keychain access denied.',
          ),
        );
      }
    }),
    vscode.commands.registerCommand('kohVibe.replaySound', () => replay?.()),
    vscode.commands.registerCommand('kohVibe.chooseSound', async (event: unknown) => {
      const which: ChimeEvent = event === 'done' ? 'done' : 'waiting';
      // No level above: this is the global setting, the last resort.
      const chosen = await pickSound(EVENT_TITLE[which](), undefined);
      if (chosen === undefined) return;
      await writeSettings(settingsPath, { [which]: chosen.sound ?? NO_SOUND });
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.reopenSession', (entry: ClosedEntry) => bringBack(entry)),
    vscode.commands.registerCommand('kohVibe.toggleSetting', (key: unknown) => {
      const toggle = SETTING_TOGGLES.find((k) => k === key);
      return toggle === undefined ? undefined : toggleSetting(toggle, !sound[toggle]);
    }),
    vscode.commands.registerCommand('kohVibe.chooseTabs', async () => {
      const current = showTabs();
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
      const target = tabsTarget(editorConfig().inspect('showTabs') ?? {});
      await editorConfig().update(
        'showTabs',
        chosen.mode,
        target === 'workspaceFolder'
          ? vscode.ConfigurationTarget.WorkspaceFolder
          : target === 'workspace'
            ? vscode.ConfigurationTarget.Workspace
            : vscode.ConfigurationTarget.Global,
      );
    }),
    vscode.commands.registerCommand('kohVibe.chooseVolume', async () => {
      const settings = soundSettings();
      const steps = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
      const sounds = await availableSounds(soundPaths);
      // The trial sound is the one already chosen; failing that, whichever
      // comes first — without which setting the volume before choosing a
      // sound would happen in silence.
      const sample = sounds.find((s) => s.name === settings.waiting) ?? sounds[0];
      const picker = vscode.window.createQuickPick();
      picker.title = vscode.l10n.t('Chime volume');
      picker.placeholder = vscode.l10n.t('The arrow keys play each level');
      picker.items = steps.map((p) => ({ label: `${p} %` }));
      picker.onDidChangeActive((active) => {
        const item = active[0];
        if (item === undefined || sample === undefined) return;
        playFile(sample.path, Number.parseInt(item.label, 10) / 100);
      });
      const chosen = await new Promise<string | undefined>((resolve) => {
        picker.onDidAccept(() => resolve(picker.selectedItems[0]?.label));
        picker.onDidHide(() => resolve(undefined));
        picker.show();
      });
      picker.dispose();
      if (chosen === undefined) return;
      await writeSettings(settingsPath, { volume: Number.parseInt(chosen, 10) / 100 });
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.installSounds', async () => {
      const target = librarySoundsDir(home);
      const already = await installedCount(target);
      if (already > 0) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Koh-Vibe: the library is already installed ({0} sounds).', already),
        );
        return;
      }
      const go = await vscode.window.showInformationMessage(
        vscode.l10n.t('Install {0} interface sounds?', LIBRARY.count),
        {
          modal: true,
          detail: vscode.l10n.t(
            '{0}, by {1} — {2}, so free for any use.\nAround 2 MB downloaded once (3 MB on disk), placed in {3}, and removable in one click.',
            LIBRARY.name,
            LIBRARY.author,
            LIBRARY.license,
            target,
          ),
        },
        INSTALL_LABEL,
      );
      if (go !== INSTALL_LABEL) return;
      const added = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Koh-Vibe: installing sounds…') },
        () => installLibrary(target),
      );
      void vscode.window.showInformationMessage(
        added === 0
          ? vscode.l10n.t('Koh-Vibe: the library could not be installed — network unreachable?')
          : vscode.l10n.t('Koh-Vibe: {0} sounds installed.', added),
      );
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.removeSounds', async () => {
      const target = librarySoundsDir(home);
      const present = await installedCount(target);
      if (present === 0) {
        void vscode.window.showInformationMessage(vscode.l10n.t('Koh-Vibe: the library is not installed.'));
        return;
      }
      const remove = vscode.l10n.t('Remove');
      const go = await vscode.window.showWarningMessage(
        vscode.l10n.t('Remove the {0} sounds of the library?', present),
        {
          modal: true,
          detail: vscode.l10n.t(
            'Only {0} is erased: the system sounds and your own stay put.',
            target,
          ),
        },
        remove,
      );
      if (go !== remove) return;
      const gone = await removeLibrary(target);
      // Zero means the removal failed, not that there was nothing: the count
      // of what was there was checked just above.
      if (gone === 0) {
        void vscode.window.showWarningMessage(
          vscode.l10n.t('Koh-Vibe: the library could not be removed — is its folder writable?'),
        );
      } else {
        void vscode.window.showInformationMessage(vscode.l10n.t('Koh-Vibe: {0} sounds removed.', gone));
      }
      await render();
    }),
    // Two commands per level, one per event, rather than a single one that
    // would then ask « which one? »: the menu must say what is about to be
    // set before it opens, or a sound gets chosen without knowing when it
    // will play.
    ...CHIME_EVENTS.flatMap((event) => [
      vscode.commands.registerCommand(`kohVibe.soundGroup.${event}`, async (node: unknown) => {
        const id = groupIdOfNode(node);
        if (id === undefined) return;
        const chosen = await pickSound(vscode.l10n.t('{0} — this folder', EVENT_TITLE[event]()), vscode.l10n.t('Global setting'));
        if (chosen === undefined) return;
        await runGroupAction(
          () => soundGroupCommand(groupsPath, id, event, chosen.sound),
          (message) => void vscode.window.showErrorMessage(message),
        );
        await render();
      }),
      vscode.commands.registerCommand(`kohVibe.soundSession.${event}`, async (node: unknown) => {
        const id = sessionIdOfNode(node);
        if (id === undefined) return;
        const chosen = await pickSound(vscode.l10n.t('{0} — this conversation', EVENT_TITLE[event]()),
          vscode.l10n.t('Folder sound'),
        );
        if (chosen === undefined) return;
        await runGroupAction(
          () => soundSessionCommand(groupsPath, id, event, chosen.sound),
          (message) => void vscode.window.showErrorMessage(message),
        );
        await render();
      }),
    ]),
    /**
     * Terminates a process a session started — and, with it, everything that
     * process started (see process/kill.ts).
     *
     * Always behind a modal confirmation naming the command: this is the only
     * gesture in the whole view that destroys something outside the extension,
     * and a row in a dashboard is an easy thing to click by accident.
     *
     * The list acted upon is the one the row was rendered from, not a fresh
     * scan: what the user agreed to kill is what they were looking at. A
     * process that exited in between simply is not there any more, which
     * `killAll` treats as the ordinary race it is.
     */
    vscode.commands.registerCommand('kohVibe.killProcess', async (node: unknown) => {
      // An orphan is resolved differently, and has to be: it belongs to no
      // session, so it appears in no per-session list. Its descendants are
      // walked from the raw table instead — the same table the row came from.
      const found = processAt(node) ?? orphanAt(node);
      if (found === undefined) return;
      const plan = killPlan(found.among, found.proc);
      const confirm = vscode.l10n.t('Terminate');
      const answer = await vscode.window.showWarningMessage(
        plan.message,
        { modal: true, ...(plan.detail === undefined ? {} : { detail: plan.detail }) },
        confirm,
      );
      if (answer !== confirm) return;
      const killed = killAll(plan.targets);
      vscode.window.setStatusBarMessage(
        killed > 1
          ? vscode.l10n.t('Koh-Vibe: {0} processes terminated', killed)
          : vscode.l10n.t('Koh-Vibe: process terminated'),
        3000,
      );
      // The row must go now rather than at the next tick: a signal takes a
      // moment to be acted on, and a row that lingers reads as a kill that
      // did not work — and invites a second click.
      await render();
    }),
    /**
     * The pid and the command line of a process row, for use outside the
     * editor — a `kill -9` the view deliberately does not offer, an `lsof`, a
     * command to rerun in a terminal.
     *
     * Both read from the rendered list rather than a fresh scan, like the
     * kill: what is copied is what the row showed.
     */
    vscode.commands.registerCommand('kohVibe.copyProcessPid', async (node: unknown) => {
      const found = processAt(node) ?? orphanAt(node);
      if (found === undefined) return;
      await vscode.env.clipboard.writeText(String(found.proc.pid));
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: pid {0} copied', found.proc.pid), 3000);
    }),
    vscode.commands.registerCommand('kohVibe.copyProcessCommand', async (node: unknown) => {
      const found = processAt(node) ?? orphanAt(node);
      if (found === undefined) return;
      const command = copyableCommand(found.proc.command);
      // Nothing to copy is not a failure worth a dialog, but silently leaving
      // the previous clipboard content in place would look like the copy
      // worked and pasted the wrong thing.
      if (command.length === 0) {
        vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: this process has no command line'), 3000);
        return;
      }
      await vscode.env.clipboard.writeText(command);
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: command copied'), 3000);
    }),
    /**
     * Copies the id of a conversation, from either view.
     *
     * The two trees do not share a node shape, and neither should have to know
     * about the other's: the id is asked of each in turn, and the first one
     * that recognises the row answers. A click that matches neither — the row
     * standing in for an empty list, a folder — leaves the clipboard alone
     * rather than writing something wrong into it.
     */
    vscode.commands.registerCommand('kohVibe.copySessionId', async (node: unknown) => {
      const id = sessionIdOfNode(node) ?? closedIdOfNode(node);
      if (id === undefined) return;
      await vscode.env.clipboard.writeText(id);
      // A notification would weigh more than the action it reports, and would
      // have to be dismissed. The status bar says it happened and withdraws.
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: conversation ID copied'), 3000);
    }),
    /**
     * Removes a conversation from the dashboard.
     *
     * Kills nothing: Claude Code runs in its own terminal, and this extension
     * only knows its traces. A conversation that is STILL ALIVE will
     * therefore reappear on its next event — or on the next Refresh, which
     * reads the process registry again. This is deliberate, and the menu
     * label says so (« remove from the list », not « close »), rather than
     * suggesting a stop that never happened.
     */
    vscode.commands.registerCommand('kohVibe.forgetSession', async (node: unknown) => {
      const id = sessionIdOfNode(node);
      if (id === undefined) return;
      try {
        await forget(id);
      } catch {
        void vscode.window.showErrorMessage(vscode.l10n.t('Koh-Vibe: this conversation could not be removed.'));
      }
    }),
    /**
     * The folder colour picker, which shows each colour ON THE FOLDER as the
     * highlighted entry moves.
     *
     * A built `QuickPick` rather than `showQuickPick`, for that one reason:
     * only the built form reports the entry under the cursor before anything
     * is confirmed. And it is needed, because a list of colour NAMES is the
     * only list VSCode can render — quick pick labels take codicons but never
     * a colour, so nothing in the list itself can show what "Indigo" looks
     * like under the current theme. The folder shows it instead.
     *
     * The preview writes nothing: it is an overlay held by the view
     * (ui/colors.ts), so closing the list without choosing restores what the
     * folder held, and no other window ever sees it.
     */
    vscode.commands.registerCommand('kohVibe.colorGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id === undefined) return;
      const items: vscode.QuickPickItem[] = [
        { label: NO_COLOR_LABEL },
        ...GROUP_COLORS.map((c) => ({ label: c.label })),
      ];
      const picker = vscode.window.createQuickPick();
      picker.items = items;
      picker.placeholder = vscode.l10n.t('Folder colour');
      // Opens on the colour the folder already has, so the list says what it
      // is today before saying what it could be.
      const current = (await readGroups(groupsPath)).groups.find((g) => g.id === id)?.color;
      const currentLabel = GROUP_COLORS.find((c) => c.id === current)?.label ?? NO_COLOR_LABEL;
      picker.activeItems = items.filter((i) => i.label === currentLabel);
      // The accepted label, and nothing else: every way out of the list that is
      // not a choice — Escape, a click elsewhere — leaves this `undefined`,
      // which `colorChoice` already reads as "closed without choosing".
      let accepted: string | undefined;
      picker.onDidChangeActive((active) => {
        const seen = colorChoice(active[0]?.label);
        // A label the palette does not know previews nothing rather than
        // clearing the folder, the same rule `colorChoice` applies to a choice.
        if (seen.kind === 'set') tree.setPreview(id, seen.color);
      });
      picker.onDidAccept(() => {
        accepted = picker.selectedItems[0]?.label;
        picker.hide();
      });
      await new Promise<void>((resolve) => {
        picker.onDidHide(() => {
          picker.dispose();
          resolve();
        });
        picker.show();
      });
      // Before the write, and on every road out: the folder goes back to what
      // it holds, and the write below — if there is one — is what changes it.
      tree.clearPreview();
      // Closing the list erases nothing: the distinction lives in colorChoice.
      const choice = colorChoice(accepted);
      if (choice.kind === 'cancel') return;
      await runGroupAction(
        () => colorGroupCommand(groupsPath, id, choice.color),
        (message) => void vscode.window.showErrorMessage(message),
      );
      await render();
    }),
    vscode.commands.registerCommand('kohVibe.deleteGroup', async (node: unknown) => {
      const id = groupIdOfNode(node);
      if (id === undefined) return;
      await runGroupAction(
        () => deleteGroupCommand(groupsPath, id),
        (message) => void vscode.window.showErrorMessage(message),
      );
      await render();
    }),
  );

  // Before the first render: the shared file does not exist yet for someone
  // who just updated, and it must be seeded with what THIS editor had in its
  // own settings. The first one started fixes the value; the following ones
  // read it — see seedSettings, which never overwrites a file that is present.
  await seedSettings(settingsPath, legacySettings);
  // Before the first render, so that a conversation lost while this window was
  // away — ended by a window reload before its tab was resumed, or removed by
  // hand — is back on screen at once.
  await refreshAll();
}

export function deactivate(): void {
  // Every resource is registered in context.subscriptions.
}
