import { readFile } from 'node:fs/promises';
import { countKohEntries } from './installer';

/**
 * Claude Code's settings file, as two readers of ours need it beside the
 * transformation itself (installer.ts): is anything of ours in it, and how
 * to write it back without it looking rewritten.
 */

/** Whether Koh-Vibe's hooks are declared there. Never throws: a file that is missing or unreadable declares none. */
export async function hooksInstalled(settingsPath: string): Promise<boolean> {
  try {
    return countKohEntries(JSON.parse(await readFile(settingsPath, 'utf8'))) > 0;
  } catch {
    return false;
  }
}

/**
 * `value` as the text to put in place of `raw`: in the file's own
 * indentation, with or without its trailing newline. It is the user's file —
 * one indented with four spaces must not come back reformatted to two, or
 * the next diff they read is ours. A file that did not exist (`undefined`)
 * gets two spaces and a newline.
 */
export function rewritten(raw: string | undefined, value: unknown): string {
  const indent = raw === undefined ? 2 : (/^[ \t]+/m.exec(raw)?.[0] ?? 2);
  const text = JSON.stringify(value, null, indent);
  return raw === undefined || raw.endsWith('\n') ? `${text}\n` : text;
}
