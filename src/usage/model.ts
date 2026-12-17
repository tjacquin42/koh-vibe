import { isRecord } from '../lib/json';

/**
 * One usage window, as Anthropic's usage endpoint reports it and as the views
 * read it.
 *
 * The observed shape:
 *   {"five_hour":{"utilization":13,"resets_at":"2026-08-14T20:10:00.000725+00:00"},
 *    "seven_day":{"utilization":3,"resets_at":"2026-08-21T13:00:00.000747+00:00"}, …}
 *
 * `resetsAt` is in SECONDS since the epoch, not milliseconds: confusing the
 * two would place the reset in 1970, or half a million hours away.
 */
export interface UsageWindow {
  percent: number;
  resetsAt: number | undefined;
}

/** A weekly window that counts one model only, named after that model. */
export interface ScopedWindow extends UsageWindow {
  name: string;
}

export interface Usage {
  fiveHour: UsageWindow | undefined;
  sevenDay: UsageWindow | undefined;
  /**
   * The per-model weekly windows, in the order the API lists them. Empty for
   * an account with no scoped limit.
   */
  models: readonly ScopedWindow[];
}

/** The deadline, an ISO 8601 date, brought to seconds; anything else is no deadline. */
function resetsAtOf(v: unknown): number | undefined {
  if (typeof v !== 'string' || v.length === 0) return undefined;
  const ms = Date.parse(v);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : undefined;
}

/**
 * A percentage must be a finite number between 0 and 100. Outside these
 * bounds, the window is ignored rather than shown: better to show nothing
 * than a gauge at -3% or 4000%, which would cast doubt on everything else.
 */
function windowOf(v: unknown): UsageWindow | undefined {
  if (!isRecord(v)) return undefined;
  const raw = v['utilization'];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100) return undefined;
  // A missing deadline does not invalidate the percentage: we show what we have.
  return { percent: raw, resetsAt: resetsAtOf(v['resets_at']) };
}

/**
 * The older per-model fields, still emitted by the API (as `null` on an
 * account without them). Read BEFORE `limits`, so that the newer list wins
 * whenever both name the same model.
 */
const LEGACY_MODEL_FIELDS = [
  ['seven_day_opus', 'Opus'],
  ['seven_day_sonnet', 'Sonnet'],
] as const;

/**
 * The windows scoped to one model. The `limits` list carries them as
 * `weekly_scoped` entries whose `scope.model.display_name` is the model,
 * with `percent` where a window says `utilization` — hence the record
 * rebuilt for `windowOf`, so that the percentage and deadline obey the one
 * rule everything else obeys. An entry that names no model, or whose
 * percentage is unusable, is dropped rather than shown as a nameless row.
 */
function modelsOf(raw: Record<string, unknown>): ScopedWindow[] {
  const byName = new Map<string, ScopedWindow>();
  for (const [field, name] of LEGACY_MODEL_FIELDS) {
    const w = windowOf(raw[field]);
    if (w !== undefined) byName.set(name, { name, ...w });
  }
  const limits = raw['limits'];
  if (Array.isArray(limits)) {
    for (const limit of limits) {
      if (!isRecord(limit) || limit['kind'] !== 'weekly_scoped') continue;
      const scope = limit['scope'];
      const model = isRecord(scope) ? scope['model'] : undefined;
      const name = isRecord(model) ? model['display_name'] : undefined;
      if (typeof name !== 'string' || name.length === 0) continue;
      const w = windowOf({ utilization: limit['percent'], resets_at: limit['resets_at'] });
      if (w !== undefined) byName.set(name, { name, ...w });
    }
  }
  return [...byName.values()];
}

/**
 * `undefined` when the response carries no usable window at all — the view
 * then shows nothing at all, rather than an empty row that would suggest
 * zero consumption.
 */
export function parseUsage(raw: unknown): Usage | undefined {
  if (!isRecord(raw)) return undefined;
  const fiveHour = windowOf(raw['five_hour']);
  const sevenDay = windowOf(raw['seven_day']);
  const models = modelsOf(raw);
  if (fiveHour === undefined && sevenDay === undefined && models.length === 0) return undefined;
  return { fiveHour, sevenDay, models };
}
