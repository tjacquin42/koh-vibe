import { readFile, stat } from 'node:fs/promises';
import { REFRESH_AFTER_MS } from '../cloud/feed';
import { writeAtomic } from '../lib/shared-file';
import { usageFile } from '../paths';
import { parseUsage, type Usage } from './model';
import { fetchUsage, readAccessToken } from './oauth';

export interface UsageReading {
  usage: Usage;
  /** Last-write date of the cache, to say how old the reading is. */
  at: number;
}

/**
 * The reading the last call to the API left in the shared cache, or
 * `undefined` — a missing or unreadable file is « no reading », never an
 * error.
 */
export async function readUsage(home: string): Promise<UsageReading | undefined> {
  const path = usageFile(home);
  try {
    const [raw, info] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
    const usage = parseUsage(JSON.parse(raw) as unknown);
    return usage === undefined ? undefined : { usage, at: info.mtimeMs };
  } catch {
    return undefined;
  }
}

/**
 * Last ATTEMPT, per state root and for this process.
 *
 * Counting attempts rather than successes is the whole point: without
 * this, an unreachable API or a refused keychain produce no file, so
 * nothing to date — and the render, which runs every two seconds, would
 * fire off a `security` call and an HTTPS request on every pass. A failure
 * must cost as little as a success.
 */
const lastAttempt = new Map<string, number>();

/** Injectable so the pacing can be tested without a keychain or network. */
export interface UsageDeps {
  readToken: () => Promise<string | undefined>;
  fetch: (token: string) => Promise<unknown>;
  now: () => number;
}

const REAL_DEPS: UsageDeps = { readToken: readAccessToken, fetch: fetchUsage, now: () => Date.now() };

/** Resets the attempt counter to zero (tests). */
export function forgetAttempts(): void {
  lastAttempt.clear();
}

/**
 * Asks the API for a reading and keeps it in the shared cache. Returns it —
 * kept or not: the figure the API just gave is worth displaying even if it
 * could not be written — or `undefined` when there is none: refused keychain,
 * offline, changed endpoint.
 */
async function ask(home: string, now: number, deps: UsageDeps): Promise<UsageReading | undefined> {
  lastAttempt.set(home, now);
  const token = await deps.readToken();
  if (token === undefined) return undefined;
  const raw = await deps.fetch(token);
  const usage = parseUsage(raw);
  if (usage === undefined) return undefined;
  await writeAtomic(usageFile(home), JSON.stringify(raw)).catch(() => undefined);
  return { usage, at: now };
}

/**
 * Asks the API for a new reading when one is due. For the render, which
 * calls this every two seconds: inside the delay it returns without reading
 * anything.
 *
 * Never fails loudly: whatever goes wrong counts as "no new reading", and
 * the old one stays displayed with its age.
 */
export async function refreshIfDue(home: string, deps: UsageDeps = REAL_DEPS): Promise<void> {
  const now = deps.now();
  if (now - (lastAttempt.get(home) ?? 0) < REFRESH_AFTER_MS) return;
  // Another window may have just done it for us: the cache is shared, and
  // two windows querying the API to display the same figure would be an
  // expense for nothing. Its reading then counts as our own attempt — the
  // next one is due after it, and nothing is read again until then.
  const cached = await readUsage(home);
  if (cached !== undefined && now - cached.at < REFRESH_AFTER_MS) {
    lastAttempt.set(home, cached.at);
    return;
  }
  await ask(home, now, deps);
}

/**
 * Asks the API now, whatever the delay — the refresh button, which would be
 * pointless if it had to wait for the deadline like an ordinary render — and
 * returns the reading to show: the new one, or failing that the last one
 * kept.
 */
export async function refreshNow(home: string, deps: UsageDeps = REAL_DEPS): Promise<UsageReading | undefined> {
  return (await ask(home, deps.now(), deps)) ?? readUsage(home);
}
