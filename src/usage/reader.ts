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

/** Injectable so the pacing can be tested without a keychain or network. */
export interface UsageDeps {
  readToken: () => Promise<string | undefined>;
  fetch: (token: string) => Promise<unknown>;
  now: () => number;
}

const REAL_DEPS: UsageDeps = { readToken: readAccessToken, fetch: fetchUsage, now: () => Date.now() };

/**
 * When the API is asked for the usage figures of a state root, by one
 * window. Never fails loudly: refused keychain, offline, changed endpoint —
 * all of that counts as "no new reading", and the old one stays displayed
 * with its age.
 */
export class UsageRefresh {
  /**
   * The last ATTEMPT. Counting attempts rather than successes is the whole
   * point: an unreachable API or a refused keychain produce no file, so
   * nothing to date — and the render, which runs every two seconds, would
   * fire off a `security` call and an HTTPS request on every pass. A failure
   * must cost as little as a success.
   */
  private lastAttempt = 0;

  constructor(
    private readonly home: string,
    private readonly deps: UsageDeps = REAL_DEPS,
  ) {}

  /**
   * Asks the API for a new reading when one is due. For the render, which
   * calls this every two seconds: inside the delay it returns without
   * reading anything.
   */
  async ifDue(): Promise<void> {
    const now = this.deps.now();
    if (now - this.lastAttempt < REFRESH_AFTER_MS) return;
    // Another window may have just done it for us: the cache is shared, and
    // two windows querying the API to display the same figure would be an
    // expense for nothing. Its reading then counts as our own attempt — the
    // next one is due after it, and nothing is read again until then.
    const cached = await readUsage(this.home);
    if (cached !== undefined && now - cached.at < REFRESH_AFTER_MS) {
      this.lastAttempt = cached.at;
      return;
    }
    await this.ask(now);
  }

  /**
   * Asks the API now, whatever the delay — the refresh button, which would
   * be pointless if it had to wait for the deadline like an ordinary render
   * — and returns the reading to show: the new one, or failing that the last
   * one kept.
   */
  async now(): Promise<UsageReading | undefined> {
    return (await this.ask(this.deps.now())) ?? readUsage(this.home);
  }

  /**
   * Asks the API for a reading and keeps it in the shared cache. Returns it
   * — kept or not: the figure the API just gave is worth displaying even if
   * it could not be written — or `undefined` when there is none.
   */
  private async ask(now: number): Promise<UsageReading | undefined> {
    this.lastAttempt = now;
    const token = await this.deps.readToken();
    if (token === undefined) return undefined;
    const raw = await this.deps.fetch(token);
    const usage = parseUsage(raw);
    if (usage === undefined) return undefined;
    await writeAtomic(usageFile(this.home), JSON.stringify(raw)).catch(() => undefined);
    return { usage, at: now };
  }
}
