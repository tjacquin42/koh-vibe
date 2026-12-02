import { rmSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { foreignFingerprint, releaseStatusLine, upgradeHooks, wrappedStatusLine } from './installer';
import { rewritten } from './settings-file';

/**
 * Brings an installation made by an older version up to this one, at
 * start-up: a new event, such as `PostToolUseFailure` (21/11), must not wait
 * for the user to think of « Install hooks » again, and the status line an
 * older version wrapped goes back to the command it wrapped (the wrapper was
 * retired in 2.0, installer.ts).
 *
 * Only our own entries move: the missing ones are added (`upgradeHooks`),
 * hooks never installed stay so, and a status line that is not ours is not
 * touched. The file is saved in the backups first, and written whole or not
 * at all. Never throws: false when nothing was written, whatever the reason.
 */
export async function upgradeInstalledHooks(settingsPath: string, backupsDir: string, now = Date.now()): Promise<boolean> {
  try {
    const raw = await readFile(settingsPath, 'utf8');
    const before: unknown = JSON.parse(raw);
    const hooked = upgradeHooks(before);
    if (hooked === undefined && wrappedStatusLine(before) === undefined) return false;
    const after = releaseStatusLine(hooked ?? before);
    // Same guard as the installer script: nothing that is not ours may move.
    if (JSON.stringify(foreignFingerprint(before)) !== JSON.stringify(foreignFingerprint(after))) return false;
    await mkdir(backupsDir, { recursive: true });
    await copyFile(settingsPath, join(backupsDir, `settings-${now}.json`));
    const tmp = `${settingsPath}.koh-vibe-${now}.tmp`;
    await writeFile(tmp, rewritten(raw, after), 'utf8');
    await rename(tmp, settingsPath);
    return true;
  } catch {
    return false;
  }
}

/** What the retired status-line wrapper left under the state root: its bridge, and the last snapshot it captured. */
const RETIRED_FILES = [join('bin', 'koh-vibe-statusline'), 'status.json'];

/**
 * Removes what an older version left under the state root and nothing reads
 * any more. Safe whether or not the status line was released yet: the entry
 * those versions wrote falls back to the command it wrapped once its bridge
 * is gone. Two small files at most, removed on the spot — the installer says
 * what it did before it returns. Never throws.
 */
export function removeRetiredFiles(home: string): void {
  for (const file of RETIRED_FILES) {
    try {
      rmSync(join(home, file), { force: true });
    } catch {
      // Not ours to insist: a file that cannot be removed is one nothing reads either.
    }
  }
}
