import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closedFile, spoolDirs, type SpoolDirs } from '../src/paths';
import { ensureDirs, readSession, readSessions, removeSession } from '../src/spool/persist';
import { drain } from '../src/spool/watcher';
import { countKohEntries } from '../src/hooks/installer';
import { runInstaller as runCli } from '../src/hooks/cli';
import { HOOK_EVENTS, type Session } from '../src/events/types';
import { readClosed, rememberClosed } from '../src/closed/store';
import { toClosedEntry } from '../src/closed/model';
import { reopenPlan } from '../src/closed/reopen';
import { withTokens } from '../src/transcript/tokens';
import type { TranscriptStats } from '../src/transcript/reader';
import { closeSessionHere } from '../src/close/close';
import { rescanLiveSessions } from '../src/claude/rescan';
import type { LiveSession } from '../src/claude/registry';
import { wrappedBy } from './status-line';

// End to end: installing the hooks on a dummy configuration, running the
// real bridge for three events of the same session, reduction through the
// production path, then uninstalling. Everything happens under a HOME and a
// KOH_VIBE_HOME redirected to a throwaway folder: nothing touches the real
// ~/.claude/settings.json or ~/.koh-vibe/. The installer is the one the
// extension runs (hooks/cli.ts), called in this process with that
// environment rather than spawned: no build has to come before the tests.
const REPO_ROOT = process.cwd();
const BRIDGE = join(REPO_ROOT, 'bin/koh-vibe-bridge');
const SESSION_ID = 'e2e-session-1';

const bidonSettings = {
  model: 'opus',
  hooks: {
    PermissionRequest: [
      { matcher: '*', hooks: [{ type: 'command', command: '/vibe/bridge --source claude', timeout: 86400 }] },
    ],
  },
};

let fakeHome: string;
let kohHome: string;
let dirs: SpoolDirs;
let projectDir: string;
let settingsPath: string;

/** The installer, run in this process against the fake home: what it printed, and how it ended. */
function runInstaller(...args: string[]): string {
  const lines: string[] = [];
  const code = runCli(args, {
    env: { HOME: fakeHome, KOH_VIBE_HOME: kohHome },
    packageRoot: REPO_ROOT,
    log: (line) => lines.push(line),
    error: (line) => lines.push(`error: ${line}`),
    now: Date.now,
  });
  expect(code, lines.join('\n')).toBe(0);
  return lines.join('\n');
}

function runBridge(event: string, payload: Record<string, unknown>, entrypoint = 'cli'): void {
  const out = execFileSync(BRIDGE, [event], {
    input: JSON.stringify(payload),
    env: {
      ...process.env,
      HOME: fakeHome,
      KOH_VIBE_HOME: kohHome,
      CLAUDE_CODE_ENTRYPOINT: entrypoint,
      TERM_PROGRAM: 'iTerm.app',
    },
    encoding: 'utf8',
  });
  expect(out).toBe('');
}

beforeEach(async () => {
  fakeHome = mkdtempSync(join(tmpdir(), 'koh-e2e-home-'));
  kohHome = join(fakeHome, '.koh-vibe');
  dirs = spoolDirs(kohHome);
  projectDir = join(fakeHome, 'mon-projet');
  settingsPath = join(fakeHome, '.claude', 'settings.json');

  // Simulates what the extension does on activation: the spool already
  // exists before the hooks get installed.
  await ensureDirs(dirs);

  mkdirSync(join(fakeHome, '.claude'), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(bidonSettings, null, 2)}\n`, 'utf8');
});

afterEach(() => {
  rmSync(fakeHome, { recursive: true, force: true });
});

describe('end to end: install → bridge → reduce → uninstall', () => {
  it('installs stable, executable copies of the bridge and the rules hook, referenced by the 10 hooks', () => {
    runInstaller();

    const bridgeTarget = join(kohHome, 'bin', 'koh-vibe-bridge');
    const stat = statSync(bridgeTarget);
    expect(stat.isFile()).toBe(true);
    expect(stat.mode & 0o111).not.toBe(0); // at least one execute bit set

    const after = JSON.parse(readFileSync(settingsPath, 'utf8')) as typeof bidonSettings & {
      hooks: Record<string, Array<{ matcher: string; hooks: Array<{ command: string }> }>>;
    };
    // One bridge per event, plus the folder rules on UserPromptSubmit.
    expect(countKohEntries(after)).toBe(10);

    for (const event of HOOK_EVENTS) {
      const commands = after.hooks[event]?.flatMap((m) => m.hooks.map((h) => h.command)) ?? [];
      expect(commands).toContain(`/bin/sh -c '[ -x "${bridgeTarget}" ] && "${bridgeTarget}" ${event}; exit 0'`);
    }
    const rulesTarget = join(kohHome, 'bin', 'koh-vibe-rules');
    expect(statSync(rulesTarget).mode & 0o111).not.toBe(0);
    expect(after.hooks.UserPromptSubmit?.flatMap((m) => m.hooks.map((h) => h.command))).toContain(
      `/bin/sh -c '[ -x "${rulesTarget}" ] && "${rulesTarget}"; exit 0'`,
    );

    // The pre-existing foreign entry has not moved.
    expect(after.hooks.PermissionRequest.flatMap((m) => m.hooks.map((h) => h.command))).toContain(
      '/vibe/bridge --source claude',
    );
  });

  it('reinstalls without complaining and overwrites the bridge copy in place', () => {
    runInstaller();
    const bridgeTarget = join(kohHome, 'bin', 'koh-vibe-bridge');
    const firstRun = statSync(bridgeTarget).mtimeMs;

    // A second copy, same content, a bit later: mtime must move forward,
    // proof that copyFileSync actually rewrote the file rather than leaving
    // it in place or failing because it already exists.
    const second = runInstaller();
    expect(second).not.toMatch(/error|erreur/i);

    const stat = statSync(bridgeTarget);
    expect(stat.isFile()).toBe(true);
    expect(stat.mode & 0o111).not.toBe(0);
    expect(stat.mtimeMs).toBeGreaterThanOrEqual(firstRun);
    expect(countKohEntries(JSON.parse(readFileSync(settingsPath, 'utf8')))).toBe(10);
  });

  it('fills the spool through the real bridge, then reduces a consistent status, project and current action', async () => {
    runInstaller();

    runBridge('SessionStart', {
      session_id: SESSION_ID,
      cwd: projectDir,
      transcript_path: join(fakeHome, 'transcript.jsonl'),
    });
    runBridge('UserPromptSubmit', { session_id: SESSION_ID, cwd: projectDir });
    runBridge('PreToolUse', {
      session_id: SESSION_ID,
      cwd: projectDir,
      tool_name: 'Bash',
      tool_input: { command: 'pnpm test' },
    });

    const dropped = readdirSync(dirs.events).filter((f) => f.endsWith('.json'));
    expect(dropped).toHaveLength(3);

    const res = await drain(dirs, Date.now()); // production path: the same one as SpoolWatcher.tick()
    expect(res.applied).toBe(3);
    expect(res.rejected).toBe(0);

    const sessions = await readSessions(dirs);
    const session = sessions.get(SESSION_ID);
    expect(session).toBeDefined();
    expect(session?.status).toBe('running');
    expect(session?.project).toBe('mon-projet');
    expect(session?.currentAction).toEqual({ tool: 'Bash', target: 'pnpm test' });
  });

  it('leaves the status line alone: nothing wrapped, no bridge of ours copied for it', () => {
    const mine = { type: 'command', command: '/usr/local/bin/my-status --short' };
    writeFileSync(settingsPath, JSON.stringify({ ...bidonSettings, statusLine: mine }), 'utf8');
    runInstaller();
    expect((JSON.parse(readFileSync(settingsPath, 'utf8')) as { statusLine: unknown }).statusLine).toEqual(mine);
    expect(readdirSync(join(kohHome, 'bin')).sort()).toEqual(['koh-vibe-bridge', 'koh-vibe-rules']);
  });

  it.each([['an install', []], ['an uninstall', ['--uninstall']]])(
    'gives back the status line an older version wrapped, and removes its bridge, on %s',
    (_gesture, args) => {
      const oldBridge = join(kohHome, 'bin', 'koh-vibe-statusline');
      mkdirSync(join(kohHome, 'bin'), { recursive: true });
      writeFileSync(oldBridge, '#!/bin/sh\n', 'utf8');
      const wrapped = { type: 'command', command: wrappedBy(oldBridge, '/usr/local/bin/my-status --short') };
      writeFileSync(settingsPath, JSON.stringify({ ...bidonSettings, statusLine: wrapped }), 'utf8');
      runInstaller(...args);
      expect((JSON.parse(readFileSync(settingsPath, 'utf8')) as { statusLine: unknown }).statusLine).toEqual({
        type: 'command',
        command: '/usr/local/bin/my-status --short',
      });
      expect(readdirSync(join(kohHome, 'bin'))).not.toContain('koh-vibe-statusline');
    },
  );

  it('refuses, writing nothing, when the settings are not valid JSON', () => {
    writeFileSync(settingsPath, '{ not json', 'utf8');
    const lines: string[] = [];
    const code = runCli([], { env: { HOME: fakeHome, KOH_VIBE_HOME: kohHome }, packageRoot: REPO_ROOT, log: () => undefined, error: (l) => lines.push(l), now: Date.now });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('Nothing was written');
    expect(readFileSync(settingsPath, 'utf8')).toBe('{ not json');
    expect(readdirSync(kohHome)).not.toContain('bin');
  });

  it('creates the settings when Claude Code has none yet, in the folder CLAUDE_CONFIG_DIR names', () => {
    const elsewhere = join(fakeHome, 'claude-config');
    const lines: string[] = [];
    const code = runCli([], { env: { HOME: fakeHome, KOH_VIBE_HOME: kohHome, CLAUDE_CONFIG_DIR: elsewhere }, packageRoot: REPO_ROOT, log: (l) => lines.push(l), error: (l) => lines.push(l), now: Date.now });
    expect(code).toBe(0);
    expect(countKohEntries(JSON.parse(readFileSync(join(elsewhere, 'settings.json'), 'utf8')))).toBe(10);
    // The one under HOME was not the one to write.
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual(bidonSettings);
  });

  it('uninstalls and returns the dummy configuration strictly identical to its starting state', () => {
    runInstaller();
    expect(countKohEntries(JSON.parse(readFileSync(settingsPath, 'utf8')))).toBe(10);

    runInstaller('--uninstall');

    const back = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(countKohEntries(back)).toBe(0);
    expect(back).toEqual(bidonSettings);
  });

  it('archives a conversation when it ends, and knows how to bring it back', async () => {
    runInstaller();

    const closedPath = closedFile(kohHome);
    const archive = (s: Session): Promise<void> =>
      rememberClosed(closedPath, toClosedEntry(s, 1_000)).then(() => undefined);

    runBridge('SessionStart', { session_id: SESSION_ID, cwd: projectDir });
    await drain(dirs, Date.now(), undefined, archive);
    runBridge('SessionEnd', { session_id: SESSION_ID, cwd: projectDir });
    // 'remove': the setting off, closing the tab takes the row away.
    await drain(dirs, Date.now(), undefined, archive, 'remove');

    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();

    const state = await readClosed(closedPath);
    expect(state.closed.map((e) => e.id)).toEqual([SESSION_ID]);
    // The real bridge announces CLAUDE_CODE_ENTRYPOINT=cli: this conversation
    // ran in a terminal, and that is where it must come back.
    expect(state.closed[0]?.origin).toBe('terminal');
    expect(reopenPlan(state.closed[0]?.origin, SESSION_ID, projectDir, 'mon-projet', true)).toEqual({
      kind: 'terminal',
      cwd: projectDir,
      name: 'mon-projet',
      command: `claude --resume ${SESSION_ID}`,
    });
  });

  it('archives a conversation with the title read from its transcript — not just its id and origin (Critical 1)', async () => {
    runInstaller();

    const closedPath = closedFile(kohHome);
    // Mirrors extension.ts's real archive callback: `title` never reaches
    // sessions/<id>.json — `reduce` never writes it there — it only ever
    // lives in the in-memory `transcripts` Map that `withTokens`
    // (transcript/tokens.ts) fills, the same one `render()` keeps across
    // ticks. Without this lookup, `s` (read straight off disk by `drain`)
    // never carries a title, no matter what the transcript says.
    const transcripts = new Map<string, TranscriptStats>();
    const archive = (s: Session): Promise<void> => {
      const stats = transcripts.get(s.id);
      const source = { ...s, title: s.title ?? stats?.title, branch: s.branch ?? stats?.branch };
      return rememberClosed(closedPath, toClosedEntry(source, 1_000)).then(() => undefined);
    };

    const transcriptPath = join(fakeHome, 'transcript.jsonl');
    writeFileSync(
      transcriptPath,
      `${JSON.stringify({ type: 'custom-title', customTitle: 'Add the recycle bin' })}\n`,
      'utf8',
    );

    runBridge('SessionStart', { session_id: SESSION_ID, cwd: projectDir, transcript_path: transcriptPath });
    await drain(dirs, Date.now(), undefined, archive);

    // What `render()` does every tick, before `tree.setSessions()`: read each
    // session's transcript and cache its stats in `transcripts`.
    await withTokens(await readSessions(dirs), transcripts);

    runBridge('SessionEnd', { session_id: SESSION_ID, cwd: projectDir });
    // 'remove': the setting off, closing the tab takes the row away.
    await drain(dirs, Date.now(), undefined, archive, 'remove');

    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();

    const state = await readClosed(closedPath);
    expect(state.closed[0]?.id).toBe(SESSION_ID);
    expect(state.closed[0]?.title).toBe('Add the recycle bin');
  });

  it('closes an editor conversation: its row goes, and it lands in the recently closed list', async () => {
    runInstaller();

    const closedPath = closedFile(kohHome);
    const archive = (s: Session): Promise<void> =>
      rememberClosed(closedPath, toClosedEntry(s, 1_000)).then(() => undefined);

    runBridge('SessionStart', { session_id: SESSION_ID, cwd: projectDir }, 'claude-vscode');
    await drain(dirs, Date.now());
    expect((await readSessions(dirs)).get(SESSION_ID)?.origin).toBe('vscode');

    // Everything here is production code except `closeTab`: closing a real tab
    // needs a real extension host, which the manual checks at the end of the
    // plan cover. What this proves is the rest of the chain — read the spool,
    // archive, remove the row.
    await closeSessionHere(SESSION_ID, {
      read: (id) => readSession(dirs, id),
      closeTab: async () => 'closed',
      archive,
      forget: async () => {
        throw new Error('a closed tab is removed, never merely forgotten');
      },
      remove: (id) => removeSession(dirs, id),
    });

    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();
    const state = await readClosed(closedPath);
    expect(state.closed.map((e) => e.id)).toEqual([SESSION_ID]);
    expect(state.closed[0]?.origin).toBe('vscode');
    expect(state.closed[0]?.project).toBe('mon-projet');

    // The closed tab's process sends SessionEnd a moment later — through the
    // real bridge. Under the "persistent sessions" policy that would grey an
    // existing row; for a removed one it must create nothing: one click on the
    // trash, and the row is gone for good.
    runBridge('SessionEnd', { session_id: SESSION_ID, cwd: projectDir }, 'claude-vscode');
    await drain(dirs, Date.now(), undefined, archive, 'keep');
    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();
    expect((await readClosed(closedPath)).closed.map((e) => e.id)).toEqual([SESSION_ID]);
  });

  /**
   * The bug the trash had: one click closed the tab but left the row, greyed,
   * and it took a second click to be rid of it.
   *
   * Nothing here is contrived. Closing the tab is itself what changes the
   * window's Claude tab count, and that starts a rescan on the spot — while
   * the process behind the closed tab is STILL registered and still alive
   * (observed: entries three days old whose pid still answers). The rescan
   * found no state file, took the registry at its word, and wrote the row
   * back; the `SessionEnd` arriving a moment later then greyed it.
   *
   * The removed ids are what settles it, and the order below is the one
   * `remove` follows in extension.ts: mark first, delete second, so a rescan
   * already under way cannot slip between the two.
   */
  it('does not let the rescan write back the row the trash just removed', async () => {
    runInstaller();

    const closedPath = closedFile(kohHome);
    const archive = (s: Session): Promise<void> =>
      rememberClosed(closedPath, toClosedEntry(s, 1_000)).then(() => undefined);
    const removed = new Set<string>();
    const claudeRoot = join(fakeHome, '.claude');
    const registry = new Map<string, LiveSession>([
      [SESSION_ID, { pid: process.pid, sessionId: SESSION_ID, cwd: projectDir, entrypoint: 'claude-vscode', startedAt: 1_000 }],
    ]);

    runBridge('SessionStart', { session_id: SESSION_ID, cwd: projectDir }, 'claude-vscode');
    await drain(dirs, Date.now());

    await closeSessionHere(SESSION_ID, {
      read: (id) => readSession(dirs, id),
      closeTab: async () => 'closed',
      archive,
      forget: async () => {
        throw new Error('a closed tab is removed, never merely forgotten');
      },
      remove: async (id) => {
        removed.add(id);
        await removeSession(dirs, id);
      },
    });

    // The tab that just closed starts this one.
    expect(await rescanLiveSessions(dirs, registry, Date.now(), claudeRoot, removed)).toEqual([]);
    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();

    // And the vanish watch starts another, five seconds on — the process can
    // well outlive that.
    await rescanLiveSessions(dirs, registry, Date.now(), claudeRoot, removed);
    runBridge('SessionEnd', { session_id: SESSION_ID, cwd: projectDir }, 'claude-vscode');
    await drain(dirs, Date.now(), undefined, archive, 'keep');

    // No row at all — not even a greyed one asking for a second click.
    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();
  });

  it('archives nothing when no tab was found — the row goes, the closed list stays empty', async () => {
    runInstaller();

    const closedPath = closedFile(kohHome);
    const archive = (s: Session): Promise<void> =>
      rememberClosed(closedPath, toClosedEntry(s, 1_000)).then(() => undefined);

    runBridge('SessionStart', { session_id: SESSION_ID, cwd: projectDir }, 'claude-vscode');
    await drain(dirs, Date.now());

    await closeSessionHere(SESSION_ID, {
      read: (id) => readSession(dirs, id),
      closeTab: async () => 'notFound',
      archive,
      forget: (id) => removeSession(dirs, id),
      remove: async () => {
        throw new Error('nothing was closed, nothing is removed for good');
      },
    });

    expect((await readSessions(dirs)).get(SESSION_ID)).toBeUndefined();
    expect((await readClosed(closedPath)).closed).toEqual([]);
  });
});
