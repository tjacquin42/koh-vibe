import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { claudeSettingsFile, kohVibeHome, spoolDirs } from '../paths';
import { installSkill, skillPaths, uninstallSkill } from '../skill/install';
import { countKohEntries, foreignFingerprint, installHooks, releaseStatusLine, uninstallHooks, wrappedStatusLine } from './installer';
import { rewritten } from './settings-file';
import { removeRetiredFiles } from './upgrade';

/**
 * Where the installer reads and writes, and where it says what it did. Given
 * rather than taken from the process: the tests run it against a throwaway
 * home, in their own process.
 */
export interface InstallerIo {
  /** `HOME`, and the two variables that relocate a root: `KOH_VIBE_HOME`, `CLAUDE_CONFIG_DIR`. */
  env: NodeJS.ProcessEnv;
  /** The package's root: where `bin/` and `skill/` are copied from. */
  packageRoot: string;
  log(line: string): void;
  error(line: string): void;
  now(): number;
}

/** A refusal: said, and nothing written. */
class Refused extends Error {}

/**
 * Installs the Koh-Vibe hooks in Claude Code's settings, or takes them out
 * with `--uninstall`, and returns the exit code. This is what « Install
 * hooks » runs, in a terminal so that every step is read as it happens: the
 * one gesture of the user's that says yes to writing under `~/.claude`.
 *
 * The file is saved first, rewritten in its own style, and written whole or
 * not at all. Nothing that is not ours may move: every foreign hook is
 * fingerprinted before and after the change, and the slightest difference
 * refuses the write rather than risk another program's tooling.
 */
export function runInstaller(argv: readonly string[], io: InstallerIo): number {
  try {
    install(argv.includes('--uninstall'), io);
    return 0;
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    io.error(`${err.message}\nNothing was written.`);
    return 1;
  }
}

function install(uninstall: boolean, io: InstallerIo): void {
  const settings = claudeSettingsFile(io.env);
  const home = kohVibeHome(io.env);
  // The hooks point at copies under the state root, never at the package:
  // an installed extension is a versioned folder that disappears at the next
  // update, and a repository can be moved or deleted.
  const copies = ['koh-vibe-bridge', 'koh-vibe-rules'].map((name) => ({
    name,
    source: join(io.packageRoot, 'bin', name),
    target: join(home, 'bin', name),
  }));
  const [bridge, rules] = copies;
  if (bridge === undefined || rules === undefined) throw new Error('the two hook commands are listed above');

  const creating = !existsSync(settings);
  const raw = creating ? '{}' : readFileSync(settings, 'utf8');
  let before: unknown;
  try {
    before = JSON.parse(raw);
  } catch (err) {
    throw new Refused(`Invalid JSON in ${settings}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!uninstall) {
    const missing = copies.find((c) => !existsSync(c.source));
    if (missing !== undefined) throw new Refused(`Hook command not found: ${missing.source}`);
  }

  const hooked = uninstall ? uninstallHooks(before) : installHooks(before, bridge.target, rules.target);
  // Either way: the status line an older version wrapped goes back to the
  // command it wrapped. Nothing takes that spot any more (installer.ts).
  const after = releaseStatusLine(hooked);

  // A count cannot prove preservation — two trees where a foreign command
  // moved elsewhere, or was lost as another appeared, can share one. So a
  // fingerprint of every foreign command, qualified by its ancestry, is
  // compared before and after.
  const fingerprint = { before: foreignFingerprint(before), after: foreignFingerprint(after) };
  if (JSON.stringify(fingerprint.before) !== JSON.stringify(fingerprint.after)) {
    const gone = fingerprint.before.filter((e) => !fingerprint.after.includes(e));
    const added = fingerprint.after.filter((e) => !fingerprint.before.includes(e));
    throw new Refused(
      [
        'Refusing to write: the fingerprint of what is not ours changed during the transformation.',
        ...(gone.length > 0 ? [`Gone (${gone.length}):\n  ${gone.join('\n  ')}`] : []),
        ...(added.length > 0 ? [`Added (${added.length}):\n  ${added.join('\n  ')}`] : []),
      ].join('\n'),
    );
  }

  if (creating) {
    io.log(`${settings} does not exist: it will be created.`);
    mkdirSync(dirname(settings), { recursive: true });
  } else {
    const backups = spoolDirs(home).backups;
    mkdirSync(backups, { recursive: true });
    const backup = join(backups, `settings-${io.now()}.json`);
    copyFileSync(settings, backup);
    io.log(`Backup: ${backup}`);
  }

  // Copied BEFORE the settings are written: a hook must never be declared
  // before the command it names exists. `copyFileSync` overwrites a previous
  // copy without complaint, so a reinstall stays idempotent.
  if (!uninstall) {
    for (const copy of copies) {
      mkdirSync(dirname(copy.target), { recursive: true });
      copyFileSync(copy.source, copy.target);
      chmodSync(copy.target, 0o755);
      io.log(`Copied: ${copy.source} → ${copy.target}`);
    }
  }

  // In the file's own style, and atomic: a concurrent reader sees the old
  // file or the new one, never half of one.
  const tmp = join(dirname(settings), `.tmp-settings-${process.pid}`);
  writeFileSync(tmp, rewritten(creating ? undefined : raw, after), 'utf8');
  renameSync(tmp, settings);
  io.log(`Koh-Vibe entries: ${countKohEntries(before)} → ${countKohEntries(after)}`);

  // Said only when it happened: the status line is the one setting shared
  // with other tools, and an older version of ours had wrapped it.
  const wrapped = wrappedStatusLine(before);
  if (wrapped !== undefined) io.log(wrapped.length === 0 ? 'Status line: freed.' : `Status line: given back to ${wrapped}`);
  // After the settings, so that the entry never names a bridge already gone
  // — though it would fall back to the wrapped command if it did.
  removeRetiredFiles(home);

  // The koh-vibe skill: what a conversation needs to know to act on the
  // dashboard (skill/install.ts). Installed with the hooks, and kept up to
  // date by the extension from then on. After the settings, and never fatal:
  // a skill that could not be copied must not undo hooks already set.
  const skill = skillPaths(io.packageRoot, home, io.env);
  try {
    if (uninstall) {
      const outcome = uninstallSkill(skill);
      if (outcome === 'removed') io.log(`Skill removed: ${skill.target}`);
      else if (outcome === 'edited') io.log(`Skill edited by hand, left in place: ${skill.target}`);
    } else {
      const outcome = installSkill(skill);
      if (outcome === 'edited') {
        io.log(`Skill not installed: ${skill.target} exists and is not Koh-Vibe's copy (edited by hand?).\n  Delete that folder, then install again to get the shipped version.`);
      } else {
        io.log(`Skill ${outcome === 'unchanged' ? 'already up to date' : 'installed'}: ${skill.target}`);
      }
    }
  } catch (err) {
    io.error(`Skill: failed (${err instanceof Error ? err.message : String(err)}). The hooks themselves are in place.`);
  }
}
