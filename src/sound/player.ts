import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { ChimeEvent } from './model';

/**
 * The two chimes, shipped inside the package: one when a conversation starts
 * waiting for the user, one when it finishes.
 *
 * They are the only two, and they are not a setting. There used to be a
 * library to download, a picker over the system's sounds, and a sound of its
 * own for each folder and each conversation; what was kept is what was
 * actually used — these two, and how loud (decided when 2.0 was scoped).
 *
 * Named after WHAT THEY ANNOUNCE, with no accent on purpose: a file name
 * travels across git, macOS and whatever unpacks the package, and a name that
 * is NFC on one side and NFD on the other looks identical while resolving to
 * nothing. Both are CC0, see resources/sounds/CREDITS.md.
 */
const CHIME_FILE: Readonly<Record<ChimeEvent, string>> = { waiting: 'Attente.wav', done: 'Fin.wav' };

/** Where a chime sits. The package's path is given, never guessed: it only exists in the extension host. */
export function chimePath(extensionPath: string, event: ChimeEvent): string {
  return join(extensionPath, 'resources', 'sounds', CHIME_FILE[event]);
}

/** Default volume: audible without startling. */
export const DEFAULT_VOLUME = 0.5;

/**
 * Clamps a volume to what `afplay` accepts. A missing or nonsensical value
 * falls back to the default rather than to silence: a corrupted setting must
 * not translate into « the sound doesn't work anymore », which would send
 * someone looking for the fault elsewhere.
 */
export function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, value));
}

/**
 * Plays the chime of an event, and never fails loudly: a missed chime must
 * not bubble up an error — the dashboard stays usable without sound. At
 * volume zero nothing is launched at all.
 *
 * `execFile`, not `exec`: nothing here must ever go through a shell.
 */
export function playChime(extensionPath: string, event: ChimeEvent, volume: number): void {
  const level = clampVolume(volume);
  if (level === 0) return;
  execFile('/usr/bin/afplay', ['-v', String(level), chimePath(extensionPath, event)], () => undefined);
}
