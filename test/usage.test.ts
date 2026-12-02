import { mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseUsage } from '../src/usage/model';
import { REFRESH_AFTER_MS } from '../src/cloud/feed';
import { readUsage, UsageRefresh, type UsageDeps } from '../src/usage/reader';
import { accessTokenOf } from '../src/usage/oauth';

// How often the cached reading is read: the render asks every two seconds
// whether a refresh is due, and inside the delay that must cost nothing.
const { reads } = vi.hoisted(() => ({ reads: { usage: 0 } }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const readFile: typeof actual.readFile = ((...args: Parameters<typeof actual.readFile>) => {
    if (String(args[0]).endsWith('usage.json')) reads.usage += 1;
    return actual.readFile(...args);
  }) as typeof actual.readFile;
  return { ...actual, readFile };
});

// The shape actually rendered by Anthropic's usage endpoint, as found cached
// on disk: a percentage under `utilization`, and an ISO date.
const API = {
  five_hour: { utilization: 13, resets_at: '2026-08-14T20:10:00.000725+00:00', limit_dollars: null },
  seven_day: { utilization: 3, resets_at: '2026-08-21T13:00:00.000747+00:00' },
  seven_day_opus: null,
};

describe('parseUsage', () => {
  it('reads the two windows of the shape the API returns', () => {
    expect(parseUsage(API)).toEqual({
      fiveHour: { percent: 13, resetsAt: Math.floor(Date.parse('2026-08-14T20:10:00.000725+00:00') / 1000) },
      sevenDay: { percent: 3, resetsAt: Math.floor(Date.parse('2026-08-21T13:00:00.000747+00:00') / 1000) },
      models: [],
    });
  });

  it('brings the deadline back to SECONDS, never milliseconds', () => {
    // An ISO date read in milliseconds would make `resetsAt` a thousand
    // times too large, and the tooltip would announce a reset in 500,000 hours.
    const u = parseUsage(API)!;
    expect(u.fiveHour!.resetsAt).toBeLessThan(2_000_000_000);
  });

  it('accepts a window with no deadline — the percentage stands on its own', () => {
    expect(parseUsage({ five_hour: { utilization: 5 } })).toEqual({
      fiveHour: { percent: 5, resetsAt: undefined },
      sevenDay: undefined,
      models: [],
    });
  });

  it('ignores a deadline that is not a readable date without losing the percentage', () => {
    for (const bad of ['pas une date', '', 0, 1786297800, null]) {
      expect(parseUsage({ five_hour: { utilization: 7, resets_at: bad } })?.fiveHour).toEqual({ percent: 7, resetsAt: undefined });
    }
  });

  it('discards an out-of-bounds percentage rather than showing an absurd gauge', () => {
    for (const bad of [-3, 101, Number.NaN, Number.POSITIVE_INFINITY, '78']) {
      expect(parseUsage({ five_hour: { utilization: bad } })).toBeUndefined();
    }
  });

  it('keeps the exact bounds', () => {
    expect(parseUsage({ five_hour: { utilization: 0 } })?.fiveHour?.percent).toBe(0);
    expect(parseUsage({ five_hour: { utilization: 100 } })?.fiveHour?.percent).toBe(100);
  });

  it('returns undefined when nothing is usable — not a zeroed-out reading', () => {
    expect(parseUsage({})).toBeUndefined();
    expect(parseUsage({ five_hour: 'nope' })).toBeUndefined();
    expect(parseUsage(null)).toBeUndefined();
    expect(parseUsage('{}')).toBeUndefined();
  });

  it('no longer reads what the retired status-line wrapper captured', () => {
    expect(parseUsage({ rate_limits: { five_hour: { used_percentage: 78, resets_at: 1786297800 } } })).toBeUndefined();
  });
});

// The per-model windows, as the API renders them today: a `limits` list whose
// `weekly_scoped` entries carry the model in `scope.model.display_name`. The
// older `seven_day_<model>` fields are still emitted (null here) and are read
// the same way when they carry something.
const SCOPED = {
  five_hour: { utilization: 43, resets_at: '2026-08-27T14:49:59.822275+00:00' },
  seven_day: { utilization: 15, resets_at: '2026-08-28T12:59:59.822297+00:00' },
  seven_day_opus: null,
  seven_day_sonnet: null,
  limits: [
    { kind: 'session', group: 'session', percent: 43, resets_at: '2026-08-27T14:49:59.822275+00:00', scope: null },
    { kind: 'weekly_all', group: 'weekly', percent: 15, resets_at: '2026-08-28T12:59:59.822297+00:00', scope: null },
    {
      kind: 'weekly_scoped',
      group: 'weekly',
      percent: 13,
      resets_at: '2026-08-28T12:59:59.822539+00:00',
      scope: { model: { id: null, display_name: 'Fable' }, surface: null },
    },
  ],
};

describe('parseUsage — the windows scoped to one model', () => {
  it('reads a weekly window scoped to a model out of `limits`, named after the model', () => {
    expect(parseUsage(SCOPED)?.models).toEqual([
      { name: 'Fable', percent: 13, resetsAt: Math.floor(Date.parse('2026-08-28T12:59:59.822539+00:00') / 1000) },
    ]);
  });

  it('ignores the unscoped limits, and a scoped one that names no model or no usable percentage', () => {
    const limits = [
      { kind: 'weekly_scoped', percent: 9, scope: { model: { display_name: '' } } },
      { kind: 'weekly_scoped', percent: 9, scope: { surface: 'code' } },
      { kind: 'weekly_scoped', percent: 140, scope: { model: { display_name: 'Opus' } } },
      { kind: 'weekly_all', percent: 9, scope: { model: { display_name: 'Opus' } } },
    ];
    expect(parseUsage({ ...SCOPED, limits })?.models).toEqual([]);
  });

  it('still reads the older `seven_day_<model>` fields, and lets `limits` win on the same name', () => {
    const legacy = {
      seven_day_opus: { utilization: 40, resets_at: '2026-08-28T12:59:59+00:00' },
      seven_day_sonnet: { utilization: 2 },
    };
    expect(parseUsage({ ...SCOPED, limits: [], ...legacy })?.models).toEqual([
      { name: 'Opus', percent: 40, resetsAt: Math.floor(Date.parse('2026-08-28T12:59:59+00:00') / 1000) },
      { name: 'Sonnet', percent: 2, resetsAt: undefined },
    ]);
    const both = { ...SCOPED, seven_day_opus: { utilization: 40 }, limits: [
      { kind: 'weekly_scoped', percent: 41, scope: { model: { display_name: 'Opus' } } },
    ] };
    expect(parseUsage(both)?.models).toEqual([{ name: 'Opus', percent: 41, resetsAt: undefined }]);
  });

  it('is a reading in its own right: a model window alone is worth showing', () => {
    const only = { limits: [{ kind: 'weekly_scoped', percent: 7, scope: { model: { display_name: 'Fable' } } }] };
    expect(parseUsage(only)).toEqual({
      fiveHour: undefined,
      sevenDay: undefined,
      models: [{ name: 'Fable', percent: 7, resetsAt: undefined }],
    });
  });
});

describe('readUsage', () => {
  const home = async (): Promise<string> => mkdtemp(join(tmpdir(), 'koh-usage-'));

  it('reads the reading cached by the call to the API, dated by its file', async () => {
    const h = await home();
    const before = Date.now();
    await writeFile(join(h, 'usage.json'), JSON.stringify(API), 'utf8');
    const r = await readUsage(h);
    expect(r?.usage.fiveHour?.percent).toBe(13);
    expect(r?.at).toBeGreaterThanOrEqual(before - 1_000);
  });

  it('ignores the snapshot the retired status-line wrapper left behind', async () => {
    const h = await home();
    await writeFile(join(h, 'status.json'), JSON.stringify(API), 'utf8');
    expect(await readUsage(h)).toBeUndefined();
  });

  it('treats absence and unreadability as « no reading », never as an error', async () => {
    const h = await home();
    expect(await readUsage(h)).toBeUndefined();
    await writeFile(join(h, 'usage.json'), 'pas du JSON', 'utf8');
    expect(await readUsage(h)).toBeUndefined();
  });
});

describe('accessTokenOf', () => {
  it('extracts the token from the keychain JSON', () => {
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: { accessToken: 'abc' } }))).toBe('abc');
  });

  it('returns undefined on anything that is not the expected shape', () => {
    expect(accessTokenOf('pas du JSON')).toBeUndefined();
    expect(accessTokenOf('{}')).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: {} }))).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: { accessToken: '' } }))).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: { accessToken: 42 } }))).toBeUndefined();
    expect(accessTokenOf('[]')).toBeUndefined();
  });
});


describe('the usage reading — its pace', () => {
  const home = (): Promise<string> => mkdtemp(join(tmpdir(), 'koh-usage-'));

  /** A window's refresher on `h`, against a keychain and an API that are scripted and counted. */
  const windowOn = (h: string, opts: { token?: string; payload?: unknown; now?: () => number } = {}) => {
    const calls = { token: 0, fetch: 0 };
    const deps: UsageDeps = {
      readToken: async () => {
        calls.token += 1;
        return opts.token;
      },
      fetch: async () => {
        calls.fetch += 1;
        return opts.payload;
      },
      now: opts.now ?? (() => Date.now()),
    };
    return { usage: new UsageRefresh(h, deps), calls };
  };

  it('queries the API and caches the reading', async () => {
    const h = await home();
    const { usage, calls } = windowOn(h, { token: 'jeton', payload: API });
    await usage.ifDue();
    expect(calls.fetch).toBe(1);
    // And the reading is readable back by another window.
    expect((await readUsage(h))?.usage.fiveHour?.percent).toBe(13);
  });

  it('does not call the API again until the delay has elapsed — and reads nothing meanwhile', async () => {
    const { usage, calls } = windowOn(await home(), { token: 'jeton', payload: API });
    await usage.ifDue();
    reads.usage = 0;
    await usage.ifDue();
    await usage.ifDue();
    expect(calls.fetch).toBe(1);
    expect(reads.usage).toBe(0);
  });

  it('does not loop retrying when access to the keychain fails', async () => {
    // The bug this test guards against: a failure writes no file, so there
    // is nothing to date. Counted as a success, the render — which runs every
    // two seconds — would relaunch `security` and an HTTPS request every tick.
    const { usage, calls } = windowOn(await home(), { token: undefined });
    for (let i = 0; i < 5; i++) await usage.ifDue();
    expect(calls.token).toBe(1);
    expect(calls.fetch).toBe(0);
  });

  it('does not loop retrying when the API answers with anything at all', async () => {
    const { usage, calls } = windowOn(await home(), { token: 'jeton', payload: { erreur: 'nope' } });
    for (let i = 0; i < 5; i++) await usage.ifDue();
    expect(calls.fetch).toBe(1);
  });

  it('calls the API again once the delay has elapsed', async () => {
    // Clock anchored on the real time: the second guard compares `now` to the
    // file's write date, which comes from the filesystem. A fake clock
    // starting from 1970 would make this cache eternally "fresh".
    let clock = Date.now();
    const { usage, calls } = windowOn(await home(), { token: 'jeton', payload: API, now: () => clock });
    await usage.ifDue();
    clock += REFRESH_AFTER_MS + 1_000;
    await usage.ifDue();
    expect(calls.fetch).toBe(2);
  });

  it('takes the reading another window just cached as its own: no request, and no read again before it is due', async () => {
    const h = await home();
    const readAt = Date.now() - 60_000;
    await writeFile(join(h, 'usage.json'), JSON.stringify(API), 'utf8');
    await utimes(join(h, 'usage.json'), readAt / 1000, readAt / 1000);
    let clock = Date.now();
    const { usage, calls } = windowOn(h, { token: 'jeton', payload: API, now: () => clock });

    await usage.ifDue();
    reads.usage = 0;
    await usage.ifDue();
    expect(calls.fetch).toBe(0);
    expect(reads.usage).toBe(0);

    // Due five minutes after THAT reading, not after our first look at it.
    clock = readAt + REFRESH_AFTER_MS + 1_000;
    await usage.ifDue();
    expect(calls.fetch).toBe(1);
  });

  it('paces each window on its own: one that just asked says nothing of another', async () => {
    // The pace used to live in a table of the module, which the tests had to
    // empty by hand between two cases.
    const h = await home();
    const first = windowOn(h, { token: undefined });
    const second = windowOn(h, { token: undefined });
    await first.usage.ifDue();
    await second.usage.ifDue();
    expect(second.calls.token).toBe(1);
  });

  it('asks right away on demand, without waiting for the deadline, and returns the new reading', async () => {
    const { usage, calls } = windowOn(await home(), { token: 'jeton', payload: API });
    await usage.ifDue();
    const r = await usage.now();
    expect(calls.fetch).toBe(2);
    expect(r?.usage.fiveHour?.percent).toBe(13);
  });

  it('keeps the previous reading when the new attempt fails', async () => {
    const h = await home();
    await windowOn(h, { token: 'jeton', payload: API }).usage.now();
    const r = await windowOn(h, { token: undefined }).usage.now();
    expect(r?.usage.fiveHour?.percent).toBe(13);
  });

  it('returns the new reading even when it could not be kept', async () => {
    // The state root is gone: nothing can be written, and the figure the API
    // just gave is still the one to show.
    const h = join(await home(), 'gone');
    const r = await windowOn(h, { token: 'jeton', payload: API }).usage.now();
    expect(r?.usage.fiveHour?.percent).toBe(13);
    expect(await readUsage(h)).toBeUndefined();
  });
});
