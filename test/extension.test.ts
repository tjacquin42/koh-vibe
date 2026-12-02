import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';

// Every path the activation touches is redirected into a throwaway sandbox
// before anything runs, through the three variables the code honours
// (paths.ts: kohVibeHome, legacyHome, claudeHome). Without this, activating
// the extension in a test would read the machine's real ~/.claude.

// render() unconditionally asks whether a usage refresh is due, with no way
// to inject a fake UsageDeps from here — unlike test/usage.test.ts, which
// builds its own refresher. Replacing the keychain read is the only way to
// keep activate() from ever reaching the real keychain or network — see
// test/oauth.test.ts for the same call, exercised directly.
vi.mock('../src/usage/oauth', () => ({
  readAccessToken: async (): Promise<string | undefined> => undefined,
  fetchUsage: async (): Promise<unknown> => undefined,
}));

import { ENGINE_COMMANDS } from '../src/commands';
import { activate } from '../src/extension';
import { readSessions } from '../src/spool/persist';
import { spoolDirs } from '../src/paths';
import { noViews } from '../src/ui/view-host';
import type { SessionsTree, TreeNode } from '../src/ui/tree';
import {
  DataTransfer as StubTransfer,
  DataTransferItem as StubItem,
  quickPick,
  registeredCommands,
  statusBarItems,
  treeViews,
  webviewViewProviders,
} from './stubs/vscode';

type Manifest = { contributes: { commands: Array<{ command: string }> } };
const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as Manifest;

/** The commands V1's own activation registers. */
const isV1Command = (command: string): boolean => command.startsWith('kohVibe.') && command !== 'kohVibe.switchInterface';

let root: string;
let subscriptions: Array<{ dispose?: () => void }>;

function fakeContext(): vscode.ExtensionContext {
  subscriptions = [];
  return {
    subscriptions,
    extensionPath: root,
    // `undefined` is an explicitly handled case (extension.ts: `stateDb =
    // context.storageUri === undefined ? undefined : …`), and the simpler of
    // the two to set up: nothing then reads the editor's own memento.
    storageUri: undefined,
    globalStorageUri: vscode.Uri.file(join(root, 'global-storage', 'state.vscdb')),
  } as unknown as vscode.ExtensionContext;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'koh-ext-'));
  process.env['KOH_VIBE_HOME'] = join(root, 'koh-vibe-home');
  process.env['KOH_VIBE_LEGACY_HOME'] = join(root, 'koh-vibe-legacy');
  process.env['CLAUDE_CONFIG_DIR'] = join(root, 'claude-home');
});

afterEach(() => {
  // Every interval, fs.watch and FocusBroker/SpoolWatcher timer activate()
  // started is registered here — the same disposal `deactivate()` leaves to
  // VSCode itself. Without it, a ticker from one test would still be running,
  // against a now-deleted sandbox, while the next test's assertions run.
  for (const sub of subscriptions) sub.dispose?.();
  registeredCommands.length = 0;
  quickPick.choose = () => undefined;
  treeViews.length = 0;
  webviewViewProviders.length = 0;
  statusBarItems.length = 0;
  delete process.env['KOH_VIBE_HOME'];
  delete process.env['KOH_VIBE_LEGACY_HOME'];
  delete process.env['CLAUDE_CONFIG_DIR'];
  rmSync(root, { recursive: true, force: true });
});

describe('activate', () => {
  it(
    'registers every command the manifest declares, creates the views, and renders once without throwing',
    async () => {
      await activate(fakeContext());

      const registered = new Set(registeredCommands.map((c) => c.command));
      // V1's own: Koh-Vibe 2's (kohVibeNext.*) and the interface switch come from next/src/host/main.ts.
      const declared = manifest.contributes.commands.map((c) => c.command).filter(isV1Command);
      // Both directions: a command declared in package.json but never
      // registered is a button that does nothing; one registered but never
      // declared can never be reached from the UI at all.
      for (const command of declared) expect(registered.has(command)).toBe(true);
      expect(registered.size).toBe(declared.length);

      expect(treeViews.map((v) => v.viewId).sort()).toEqual(
        [
          'kohVibe.sessions',
          'kohVibe.processes',
          'kohVibe.settings',
          'kohVibe.closed',
          'kohVibe.routines',
          'kohVibe.artifacts',
        ].sort(),
      );
      expect(webviewViewProviders.map((p) => p.viewId)).toEqual(['kohVibe.usage']);

      // Set once in the StatusSummary constructor, regardless of what render()
      // goes on to display.
      expect(statusBarItems).toHaveLength(1);
      expect(statusBarItems[0]?.command).toBe('kohVibe.sessions.focus');
      expect(statusBarItems[0]?.name).toBe('Koh-Vibe');
    },
    10_000,
  );

  it(
    'hides the status bar summary on an empty dashboard, rather than showing a count of zero',
    async () => {
      await activate(fakeContext());
      expect(statusBarItems[0]?.visible).toBe(false);
    },
    10_000,
  );

  it(
    'leaves a guard clause rather than throwing, for a command invoked with no matching row',
    async () => {
      await activate(fakeContext());
      const byId = (command: string): ((...args: unknown[]) => unknown) => {
        const found = registeredCommands.find((c) => c.command === command);
        if (found === undefined) throw new Error(`${command} was not registered`);
        return found.callback;
      };

      // `undefined` is not a tree node of any kind: `sessionIdOfNode` and
      // `groupIdOfNode` both read it as "no id", which every one of these
      // handlers treats as nothing to act on.
      await expect(byId('kohVibe.copySessionId')(undefined)).resolves.toBeUndefined();
      await expect(byId('kohVibe.sleepSession')(undefined)).resolves.toBeUndefined();
      await expect(byId('kohVibe.closeSession')(undefined)).resolves.toBeUndefined();
      await expect(byId('kohVibe.forgetSession')(undefined)).resolves.toBeUndefined();
      await expect(byId('kohVibe.deleteGroup')(undefined)).resolves.toBeUndefined();
      await expect(byId('kohVibe.renameGroup')(undefined)).resolves.toBeUndefined();
      // Not one of the two real toggles: `SETTING_TOGGLES.find` finds
      // nothing, and the command is a no-op rather than a thrown error.
      expect(byId('kohVibe.toggleSetting')('not-a-real-toggle')).toBeUndefined();
      // A no-op registered so a title button always has a command to bind
      // to; package.json keeps it disabled.
      expect(byId('kohVibe.rescanning')()).toBeUndefined();
    },
    10_000,
  );

  it(
    'removes what the retired status-line wrapper left under the state root',
    async () => {
      const home = process.env['KOH_VIBE_HOME'];
      if (home === undefined) throw new Error('KOH_VIBE_HOME was not set');
      mkdirSync(join(home, 'bin'), { recursive: true });
      writeFileSync(join(home, 'bin', 'koh-vibe-statusline'), '#!/bin/sh\n', 'utf8');
      writeFileSync(join(home, 'status.json'), '{}', 'utf8');

      await activate(fakeContext());

      await vi.waitFor(() => {
        expect(existsSync(join(home, 'bin', 'koh-vibe-statusline'))).toBe(false);
        expect(existsSync(join(home, 'status.json'))).toBe(false);
      });
    },
    10_000,
  );

  it(
    'clears out what was set aside in rejected/ too long ago to matter',
    async () => {
      const home = process.env['KOH_VIBE_HOME'];
      if (home === undefined) throw new Error('KOH_VIBE_HOME was not set');
      const rejected = join(home, 'events', 'rejected');
      mkdirSync(rejected, { recursive: true });
      writeFileSync(join(rejected, 'old.json'), 'not an event', 'utf8');
      writeFileSync(join(rejected, 'recent.json'), 'not an event', 'utf8');
      const lastYear = Date.now() / 1000 - 365 * 86_400;
      utimesSync(join(rejected, 'old.json'), lastYear, lastYear);

      await activate(fakeContext());

      await vi.waitFor(() => expect(existsSync(join(rejected, 'old.json'))).toBe(false));
      expect(existsSync(join(rejected, 'recent.json'))).toBe(true);
    },
    10_000,
  );

  it(
    'picks the legacy state back up when the new root does not exist yet',
    async () => {
      const legacy = process.env['KOH_VIBE_LEGACY_HOME'];
      if (legacy === undefined) throw new Error('KOH_VIBE_LEGACY_HOME was not set');
      mkdirSync(join(legacy, 'sessions'), { recursive: true });
      writeFileSync(join(legacy, 'sessions', 'old.json'), '{}', 'utf8');

      await activate(fakeContext());

      // migrateLegacyHome renames the folder itself: once activation has
      // run, the legacy root is gone and the new one carries what it held.
      const home = process.env['KOH_VIBE_HOME'];
      if (home === undefined) throw new Error('KOH_VIBE_HOME was not set');
      expect(existsSync(legacy)).toBe(false);
      expect(existsSync(join(home, 'sessions', 'old.json'))).toBe(true);
    },
    10_000,
  );
});

describe('the engine without its views (Koh-Vibe 2, after the switch-over)', () => {
  it(
    'shows no view and no status item, still registers every command, and still drains the spool',
    async () => {
      await activate(fakeContext(), noViews);

      expect(treeViews).toHaveLength(0);
      expect(webviewViewProviders).toHaveLength(0);
      expect(statusBarItems).toHaveLength(0);
      const registered = new Set(registeredCommands.map((c) => c.command));
      for (const command of manifest.contributes.commands.map((c) => c.command).filter(isV1Command)) expect(registered.has(command)).toBe(true);
      // What the new views run, some of it named in no menu: the manifest does not list it.
      for (const command of Object.values(ENGINE_COMMANDS)) expect(registered.has(command), command).toBe(true);

      // A hook through the real bridge: the engine reduces it into the
      // session's state file, views or not.
      const home = process.env['KOH_VIBE_HOME'];
      if (home === undefined) throw new Error('KOH_VIBE_HOME was not set');
      execFileSync(join(__dirname, '..', 'bin', 'koh-vibe-bridge'), ['SessionStart'], {
        input: JSON.stringify({ session_id: 'headless-1', cwd: root, transcript_path: join(root, 't.jsonl') }),
        env: { ...process.env, KOH_VIBE_HOME: home, CLAUDE_CODE_ENTRYPOINT: 'cli' },
        encoding: 'utf8',
      });
      await vi.waitFor(async () => expect((await readSessions(spoolDirs(home))).get('headless-1')).toBeDefined(), { timeout: 8_000, interval: 100 });
    },
    15_000,
  );
});

describe('the settings, known before the first event is drained', () => {
  it(
    'takes an ended conversation off the list at start-up when sessions are not persistent',
    async () => {
      // The first drain runs as the window opens. It used to run on the
      // default settings — persistent — until the first render had read the
      // real ones: an end drained in between kept its row, greyed, for good.
      const home = process.env['KOH_VIBE_HOME'] ?? '';
      mkdirSync(join(home, 'sessions'), { recursive: true });
      mkdirSync(join(home, 'events'), { recursive: true });
      const transcript = join(root, 'transcript.jsonl');
      writeFileSync(transcript, '{}\n');
      writeFileSync(join(home, 'settings.json'), JSON.stringify({ version: 1, persistent: false }));
      writeFileSync(
        join(home, 'sessions', 's1.json'),
        JSON.stringify({ id: 's1', cwd: root, project: 'koh', origin: 'terminal', status: 'idle', toolCount: 1, lastEventAt: 1, transcriptPath: transcript }),
      );
      const at = Date.now();
      writeFileSync(
        join(home, 'events', `${at}-0000000001-SessionEnd.json`),
        JSON.stringify({ event: 'SessionEnd', at, entrypoint: 'cli', termProgram: '', payload: { session_id: 's1', cwd: root } }),
      );

      await activate(fakeContext(), noViews);

      await vi.waitFor(() => expect(readdirSync(join(home, 'events')).filter((f) => f.endsWith('.json'))).toEqual([]), { timeout: 8_000, interval: 50 });
      expect((await readSessions(spoolDirs(home))).has('s1')).toBe(false);
    },
    15_000,
  );
});

describe('a window that did not drain the event', () => {
  it(
    'shows what another window wrote without waiting for its own timer',
    async () => {
      // One window drains the spool at a time (spool/lock.ts): the others
      // learn of a conversation that now waits from the state it wrote. The
      // two-second timer is frozen here, so nothing but that can redraw.
      vi.useFakeTimers({ toFake: ['setInterval'] });
      try {
        await activate(fakeContext());
        expect(statusBarItems[0]?.visible).toBe(false);

        const home = process.env['KOH_VIBE_HOME'] ?? '';
        mkdirSync(join(home, 'sessions'), { recursive: true });
        const waiting = JSON.stringify({ id: 's1', cwd: root, project: 'koh', origin: 'terminal', status: 'waiting', toolCount: 0, lastEventAt: Date.now() });
        // Written again until seen: a watch set a moment ago may not be listening yet.
        for (let turn = 0; turn < 80 && statusBarItems[0]?.visible !== true; turn += 1) {
          writeFileSync(join(home, 'sessions', 's1.json'), waiting);
          await new Promise((resolve) => setTimeout(resolve, 50));
        }

        expect(statusBarItems[0]?.visible).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    },
    15_000,
  );
});

describe('a command a subagent runs, from the real bridge to the state every window reads', () => {
  it(
    'is kept with its conversation once the hook is drained',
    async () => {
      await activate(fakeContext(), noViews);
      const home = process.env['KOH_VIBE_HOME'];
      if (home === undefined) throw new Error('KOH_VIBE_HOME was not set');
      execFileSync(join(__dirname, '..', 'bin', 'koh-vibe-bridge'), ['PreToolUse'], {
        input: JSON.stringify({ session_id: 'with-agent', cwd: root, tool_name: 'Bash', tool_input: { command: 'pnpm dev' }, agent_id: 'a75a44d961c4d575b', agent_type: 'general-purpose' }),
        env: { ...process.env, KOH_VIBE_HOME: home, CLAUDE_CODE_ENTRYPOINT: 'claude-vscode' },
        encoding: 'utf8',
      });
      await vi.waitFor(
        async () =>
          expect((await readSessions(spoolDirs(home))).get('with-agent')?.agentCalls).toMatchObject([
            { target: 'pnpm dev', id: 'a75a44d961c4d575b', type: 'general-purpose' },
          ]),
        { timeout: 8_000, interval: 100 },
      );
    },
    15_000,
  );
});

describe('the transcripts, read once for every window and both interfaces', () => {
  const title = (text: string): string => `${JSON.stringify({ type: 'ai-title', aiTitle: text })}\n`;

  /** One open conversation in the sandbox, pointing at a transcript that says `said`. */
  function conversation(said: string): { home: string; transcript: string } {
    const home = process.env['KOH_VIBE_HOME'] ?? '';
    mkdirSync(join(home, 'sessions'), { recursive: true });
    const transcript = join(root, 'transcript.jsonl');
    writeFileSync(transcript, title(said));
    writeFileSync(
      join(home, 'sessions', 's1.json'),
      JSON.stringify({ id: 's1', cwd: root, project: 'koh', origin: 'terminal', status: 'idle', toolCount: 2, lastEventAt: Date.now(), transcriptPath: transcript }),
    );
    return { home, transcript };
  }

  it(
    'hands over what it read, once its first pass is done',
    async () => {
      conversation('Read from the transcript');

      const engine = await activate(fakeContext(), noViews);
      await engine.named;

      expect(engine.transcripts.get('s1')?.title).toBe('Read from the transcript');
    },
    15_000,
  );

  it(
    'starts from what the last window kept: a transcript already read is not read again',
    async () => {
      const { home, transcript } = conversation('Read from the transcript');
      // Kept as read to its last byte, under another name than the file holds:
      // the name shown says which of the two was believed.
      writeFileSync(
        join(home, 'transcripts.json'),
        JSON.stringify({ version: 1, stats: { s1: { offset: statSync(transcript).size, input: 0, output: 0, aiTitle: 'Kept by the last window' } } }),
      );

      const engine = await activate(fakeContext(), noViews);
      await engine.named;

      expect(engine.transcripts.get('s1')?.title).toBe('Kept by the last window');
    },
    15_000,
  );

  it(
    'keeps what it read for the next window',
    async () => {
      const { home, transcript } = conversation('Read from the transcript');

      const engine = await activate(fakeContext(), noViews);
      await engine.named;

      await vi.waitFor(
        () => {
          const kept = JSON.parse(readFileSync(join(home, 'transcripts.json'), 'utf8')) as { stats: Record<string, { offset: number; aiTitle: string }> };
          expect(kept.stats['s1']).toMatchObject({ offset: statSync(transcript).size, aiTitle: 'Read from the transcript' });
        },
        { timeout: 8_000, interval: 100 },
      );
    },
    15_000,
  );
});

describe('a conversation whose process is gone and never said so', () => {
  it(
    'is ended once the registry, which lists another process, no longer lists it',
    async () => {
      const home = process.env['KOH_VIBE_HOME'] ?? '';
      const registry = join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'sessions');
      mkdirSync(join(home, 'sessions'), { recursive: true });
      mkdirSync(registry, { recursive: true });
      // A transcript, or its end would take the row away: one that never got a message never was a conversation.
      const transcript = join(root, 'transcript.jsonl');
      writeFileSync(transcript, '{}\n');
      const row = (id: string): string =>
        JSON.stringify({ id, cwd: root, project: 'koh', origin: 'vscode', status: 'running', toolCount: 2, lastEventAt: Date.now() - 3_600_000, inFlightSince: Date.now() - 3_600_000, transcriptPath: transcript });
      writeFileSync(join(home, 'sessions', 'killed.json'), row('killed'));
      writeFileSync(join(home, 'sessions', 'alive.json'), row('alive'));
      // The registry lists one live process — this very test — for « alive » only.
      writeFileSync(join(registry, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'alive', cwd: root, entrypoint: 'claude-vscode' }));

      await activate(fakeContext(), noViews);

      await vi.waitFor(async () => expect((await readSessions(spoolDirs(home))).get('killed')?.endedAt).toBeDefined(), { timeout: 8_000, interval: 100 });
      const sessions = await readSessions(spoolDirs(home));
      expect(sessions.get('killed')?.status).toBe('idle');
      expect(sessions.get('killed')).not.toHaveProperty('inFlightSince');
      expect(sessions.get('alive')).not.toHaveProperty('endedAt');
    },
    15_000,
  );
});

describe('artifacts filed in a Sessions folder, through the activated extension', () => {
  const command = (id: string): ((...args: unknown[]) => unknown) => {
    const found = registeredCommands.find((c) => c.command === id);
    if (found === undefined) throw new Error(`${id} was not registered`);
    return found.callback;
  };
  const groupsFile = (): string => join(process.env['KOH_VIBE_HOME'] ?? '', 'groups.json');
  const withFolder = (): void => {
    mkdirSync(process.env['KOH_VIBE_HOME'] ?? '', { recursive: true });
    writeFileSync(groupsFile(), JSON.stringify({ version: 1, groups: [{ id: 'g1', name: 'VIDEO', order: 0 }] }));
  };
  const filed = (): unknown => (JSON.parse(readFileSync(groupsFile(), 'utf8')) as { artifacts?: unknown }).artifacts;

  it(
    'puts a page in the folder picked from the Artifacts view’s menu',
    async () => {
      withFolder();
      await activate(fakeContext());
      // The first entry of the list: the folder, before « New folder… ».
      quickPick.choose = (items) => items[0];
      const row = { kind: 'artifact', artifact: { slug: 'a1', title: 'Carnet', pinned: false } };
      await command('kohVibe.fileArtifactInFolder')(row, [row]);
      expect(filed()).toEqual({ a1: { group: 'g1', title: '' } });
    },
    10_000,
  );

  it(
    'files a page dropped on a folder, in the shape the editor delivers a drop from another view',
    async () => {
      withFolder();
      await activate(fakeContext());
      const sessions = treeViews.find((v) => v.viewId === 'kohVibe.sessions');
      // The view's own controller, as the editor would call it on the drop.
      const controller = sessions?.dragAndDropController as SessionsTree | undefined;
      const data = new StubTransfer();
      const mime = 'application/vnd.code.tree.kohvibe.artifacts';
      data.append(mime, new StubItem(JSON.stringify({ id: 'kohVibe.artifacts', itemHandles: ['1/artifact:a1'] })));
      data.append(mime, new StubItem(JSON.stringify(['a1'])));
      const folder: TreeNode = { kind: 'group', group: { id: 'g1', name: 'VIDEO', order: 0 }, sessions: [] };
      expect(controller).toBeDefined();
      await controller?.handleDrop(folder, data as unknown as vscode.DataTransfer);
      expect(filed()).toEqual({ a1: { group: 'g1', title: '' } });
    },
    10_000,
  );
});
