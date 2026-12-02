import { clampVolume, DEFAULT_VOLUME } from '../sound/player';
import { isRecord } from '../lib/json';

/**
 * The settings, shared between EVERY editor on the machine.
 *
 * They used to live in VSCode's settings, so in each editor's own separate
 * settings: the same machine would chime at one volume in one window and at
 * another in the next, for the same user. The classification into folders had
 * already settled the question — a shared file under `~/.koh-vibe` — and
 * there was no reason for these to escape it.
 */
export interface AppSettings {
  /** How loud the two chimes play, 0–1 as `afplay` takes it. The chimes themselves are fixed (sound/player.ts). */
  volume: number;
  /**
   * What closing a tab does to its conversation. `true`: the row stays in the
   * list, greyed out, in its folder, and a click reopens it. `false`: the row
   * goes, and the conversation is only kept in the "Recently closed" history.
   *
   * Shared for a stronger reason than the volume: the drain that applies
   * `SessionEnd` runs in every window, and two windows applying two different
   * policies to the same file would fight over it.
   */
  persistent: boolean;
  /**
   * Whether a conversation left out of every folder — a temporary one —
   * leaves the list after a day without activity (store/temporary.ts).
   */
  expireTemporary: boolean;
  /**
   * Whether the status dots turn. `false` swaps in a still set of icons, drawn
   * from the same shapes stopped at their starting angle — never a different
   * design, so nothing about a row becomes unreadable by turning motion off.
   *
   * Shared like the rest, and worth saying why: someone who finds a spinning
   * sidebar distracting finds it distracting in every window, not in one.
   * Note that a viewer whose SYSTEM asks for less motion already gets the
   * still frame, whatever this says — the icons carry their own
   * `prefers-reduced-motion` rule. This setting is for the choice, not the
   * accommodation.
   */
  animate: boolean;
}

export function defaultSettings(): AppSettings {
  return { volume: DEFAULT_VOLUME, persistent: true, expireTemporary: true, animate: true };
}

function flag(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * An unreadable file counts as "default settings": the dashboard has to
 * display no matter what.
 *
 * Each field falls back to its default SEPARATELY: a corrupted volume must
 * not drag the checkboxes down with it. A field this version does not know —
 * the sound names older versions stored — is not read, and so not written
 * back.
 */
export function parseSettings(raw: string): AppSettings {
  let root: unknown;
  try {
    root = JSON.parse(raw);
  } catch {
    return defaultSettings();
  }
  if (!isRecord(root)) return defaultSettings();
  const base = defaultSettings();
  return {
    // `clampVolume` already falls back to the default value rather than to
    // silence: a corrupted setting must not translate into "sound stopped
    // working", which would send the search for the bug elsewhere.
    volume: clampVolume(root['volume']),
    persistent: flag(root['persistent'], base.persistent),
    expireTemporary: flag(root['expireTemporary'], base.expireTemporary),
    animate: flag(root['animate'], base.animate),
  };
}

/**
 * What ticking one checkbox writes — one key, computed, never a branch.
 *
 * The branch it replaces was `key === 'persistent' ? { persistent: on } : {
 * expireTemporary: on }`, a BINARY ternary over what became a three-member
 * union. Ticking the third box wrote the second setting, and nothing ever
 * wrote the third. TypeScript could say nothing: a ternary covering two of
 * three cases is perfectly valid code, and there is no exhaustiveness to
 * check in an expression that never claims to be exhaustive.
 *
 * A computed key cannot drift that way. A fourth toggle added tomorrow is
 * handled the moment it exists, and `AppSettingsToggle` keeps the key honest
 * — only a boolean field of the settings can be one.
 */
export type AppSettingsToggle = {
  [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never;
}[keyof AppSettings];

export function settingsPatch(key: AppSettingsToggle, on: boolean): Partial<AppSettings> {
  return { [key]: on };
}

export function serializeSettings(s: AppSettings): string {
  return `${JSON.stringify(
    { version: 1, volume: clampVolume(s.volume), persistent: s.persistent, expireTemporary: s.expireTemporary, animate: s.animate },
    null,
    2,
  )}\n`;
}
