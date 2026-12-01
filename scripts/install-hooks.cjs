#!/usr/bin/env node
// Installs or uninstalls the koh-vibe hooks in ~/.claude/settings.json.
//   node scripts/install-hooks.cjs --bridge <path>
//   node scripts/install-hooks.cjs --uninstall
const {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} = require('node:fs');
const { homedir } = require('node:os');
const { dirname, join } = require('node:path');
const {
  countKohEntries,
  foreignFingerprint,
  installHooks,
  uninstallHooks,
  releaseStatusLine,
  wrappedStatusLine,
} = require('../out/hooks/installer.js');
const { removeRetiredFiles } = require('../out/hooks/upgrade.js');
const { kohVibeHome, spoolDirs } = require('../out/paths.js');
const { installSkill, skillPaths, uninstallSkill } = require('../out/skill/install.js');

const SETTINGS = join(homedir(), '.claude', 'settings.json');
const HOME = kohVibeHome();
const BACKUPS = spoolDirs(HOME).backups;
const uninstall = process.argv.includes('--uninstall');
const bridgeArg = process.argv.indexOf('--bridge');
// Source to copy, never the hooks' target. Resolved next to the script
// itself, never from the cwd: this way the script behaves identically
// whether launched from the repository (scripts/ and bin/ are siblings) or
// from the installed extension (same tree inside the .vsix, cf. .vscodeignore).
// `--bridge` with no value after it: refused right away with a message,
// rather than letting existsSync(undefined) throw a TypeError further down.
if (bridgeArg > -1 && process.argv[bridgeArg + 1] === undefined) {
  fail(`--bridge expects a path.\nNothing was written.`);
}
const bridgeSource =
  bridgeArg > -1 ? process.argv[bridgeArg + 1] : join(__dirname, '..', 'bin', 'koh-vibe-bridge');
// Stable target, under kohVibeHome(): neither the repository nor the
// installed extension is a stable location (the former can be moved or
// deleted, the latter is a versioned folder that disappears on the next
// update). The hooks always point at this copy, never at the source.
const bridgeTarget = join(HOME, 'bin', 'koh-vibe-bridge');
// Second, same rule for source and target: the folder rules hook, which adds
// a folder's rules to the context of the conversations filed in it
// (bin/koh-vibe-rules).
const rulesSource = join(__dirname, '..', 'bin', 'koh-vibe-rules');
const rulesTarget = join(HOME, 'bin', 'koh-vibe-rules');

function fail(message) {
  console.error(message);
  process.exit(1);
}

/**
 * Detects the indentation and the presence of a trailing newline in the
 * original file, so as to rewrite it in the same style rather than impose
 * our own: a file indented with four spaces must not come back reformatted
 * to two.
 */
function detectStyle(raw) {
  const match = /^[ \t]+/m.exec(raw);
  return { indent: match ? match[0] : 2, newline: raw.endsWith('\n') };
}

let raw;
let creating = false;
if (existsSync(SETTINGS)) {
  raw = readFileSync(SETTINGS, 'utf8');
} else {
  creating = true;
  raw = '{}';
}

let before;
try {
  before = JSON.parse(raw);
} catch (err) {
  fail(`Invalid JSON in ${SETTINGS}: ${err.message}\nNothing was written.`);
  return; // fail() exits the process; the return is a belt-and-suspenders guard, not a requirement
}

if (!uninstall && !existsSync(bridgeSource)) {
  fail(`Bridge not found: ${bridgeSource}\nNothing was written.`);
}

const style = creating ? { indent: 2, newline: true } : detectStyle(raw);
const afterHooks = uninstall ? uninstallHooks(before) : installHooks(before, bridgeTarget, rulesTarget);
// Either way: the status line an older version wrapped goes back to the
// command it wrapped. Nothing takes that spot any more (hooks/installer.ts).
const after = releaseStatusLine(afterHooks);

// Safety net: a count cannot prove preservation (two trees where a foreign
// command moved elsewhere, or was lost at the same time another one
// appeared, can share the same count). So a fingerprint — every foreign
// command qualified by its ancestry — is compared before and after the
// transformation, and writing is refused at the slightest discrepancy rather
// than risk losing another program's tooling (e.g. Vibe Island).
function diffFingerprints(beforeFp, afterFp) {
  const beforeSet = new Set(beforeFp);
  const afterSet = new Set(afterFp);
  return {
    gone: beforeFp.filter((e) => !afterSet.has(e)),
    added: afterFp.filter((e) => !beforeSet.has(e)),
  };
}

const fpBefore = foreignFingerprint(before);
const fpAfter = foreignFingerprint(after);
if (JSON.stringify(fpBefore) !== JSON.stringify(fpAfter)) {
  const { gone, added } = diffFingerprints(fpBefore, fpAfter);
  fail(
    [
      `Refusing to write: the fingerprint of what is not ours changed during the transformation.`,
      gone.length > 0 ? `Gone (${gone.length}):\n  ${gone.join('\n  ')}` : null,
      added.length > 0 ? `Added (${added.length}):\n  ${added.join('\n  ')}` : null,
      `Nothing was written.`,
    ]
      .filter((line) => line !== null)
      .join('\n'),
  );
}

if (creating) {
  console.log(`${SETTINGS} does not exist: it will be created.`);
  mkdirSync(dirname(SETTINGS), { recursive: true });
} else {
  mkdirSync(BACKUPS, { recursive: true });
  const backup = join(BACKUPS, `settings-${Date.now()}.json`);
  copyFileSync(SETTINGS, backup);
  console.log(`Backup: ${backup}`);
}

// Copy the bridge before writing settings.json: if the copy fails (source
// gone between the check and here, disk full…), the hooks referenced in
// settings.json must never be set before the target exists. copyFileSync
// overwrites a previous copy without complaint: a reinstall stays idempotent.
if (!uninstall) {
  mkdirSync(dirname(bridgeTarget), { recursive: true });
  copyFileSync(bridgeSource, bridgeTarget);
  chmodSync(bridgeTarget, 0o755);
  console.log(`Bridge copied: ${bridgeSource} → ${bridgeTarget}`);
  copyFileSync(rulesSource, rulesTarget);
  chmodSync(rulesTarget, 0o755);
  console.log(`Folder rules hook copied: ${rulesSource} → ${rulesTarget}`);
}

// Atomic write: a concurrent reader sees the old file or the new one, never a
// half-written file.
const serialized = JSON.stringify(after, null, style.indent);
const tmp = join(dirname(SETTINGS), `.tmp-settings-${process.pid}`);
writeFileSync(tmp, style.newline ? `${serialized}\n` : serialized, 'utf8');
renameSync(tmp, SETTINGS);

console.log(`Koh-Vibe entries: ${countKohEntries(before)} → ${countKohEntries(after)}`);

// Said only when it happened: the status line is the one setting shared with
// other tools, and an older version of ours had wrapped it.
const wrapped = wrappedStatusLine(before);
if (wrapped !== undefined) {
  console.log(wrapped.length === 0 ? 'Status line: freed.' : `Status line: given back to ${wrapped}`);
}
// After settings.json, so that the entry never names a bridge already gone —
// though it would fall back to the wrapped command if it did. Never throws.
void removeRetiredFiles(HOME);

// The koh-vibe skill: what a conversation needs to know to act on the
// dashboard (src/skill/install.ts). Installed with the hooks — the one
// gesture of the user's that says yes to writing under ~/.claude — and kept
// up to date by the extension from then on. After settings.json, and never
// fatal: a skill that could not be copied must not undo hooks already set.
const skill = skillPaths(join(__dirname, '..'), HOME);
try {
  if (uninstall) {
    const outcome = uninstallSkill(skill);
    if (outcome === 'removed') console.log(`Skill removed: ${skill.target}`);
    else if (outcome === 'edited') console.log(`Skill edited by hand, left in place: ${skill.target}`);
  } else {
    const outcome = installSkill(skill);
    if (outcome === 'edited') {
      console.log(
        `Skill not installed: ${skill.target} exists and is not Koh-Vibe's copy (edited by hand?).\n` +
          `  Delete that folder, then install again to get the shipped version.`,
      );
    } else {
      console.log(`Skill ${outcome === 'unchanged' ? 'already up to date' : 'installed'}: ${skill.target}`);
    }
  }
} catch (err) {
  console.error(`Skill: failed (${err.message}). The hooks themselves are in place.`);
}
