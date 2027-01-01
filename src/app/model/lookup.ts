// Values calculated from forecast lists, never stored (docs/system-design.md §3.4).
// Runs on every cursor move: binary search, and only forecastsIn allocates.
import { Between, Daylight, Trend } from "./enums.ts";
import type { Sky } from "./enums.ts";
import { ForecastTypes } from "./forecast-types.ts";
import type { CategoryTypeId, ForecastTypeId, NumberTypeId } from "./forecast-types.ts";
import { MINUTE } from "./time.ts";
import type { CategoryForecast, Forecast, ForecastSet, Instant, NumberForecast, TimeRange } from "./types.ts";

const NONE: readonly never[] = [];
const TREND_AHEAD = 10 * MINUTE;
/** Readings further apart than this are a gap: nothing is drawn or interpolated across it (PRD, DS §6). */
export const MAX_GAP = 120 * MINUTE;

const listOf = (set: ForecastSet, type: ForecastTypeId): readonly Forecast[] => set.forecasts[type] ?? NONE;

/** Index of the first reading at or after `t`; `list.length` if there is none. */
function firstAtOrAfter(list: readonly Forecast[], t: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]!.time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The single reading that answers for `t` under the hourEnding, hold and none rules. */
function readingAt(list: readonly Forecast[], between: Between, t: number): Forecast | undefined {
  const i = firstAtOrAfter(list, t);
  const next = list[i];
  if (next?.time === t || between === Between.hourEnding) return next;
  return between === Between.hold ? list[i - 1] : undefined;
}

/** Degrees from `a` to `b` the shorter way round, in [-180, 180). */
const turn = (a: number, b: number): number => ((((b - a + 180) % 360) + 360) % 360) - 180;
const compass = (degrees: number): number => ((degrees % 360) + 360) % 360;

export function valueAt(set: ForecastSet, type: NumberTypeId, t: Instant): number | null {
  const list = listOf(set, type) as readonly NumberForecast[];
  const between: Between = ForecastTypes[type].between;
  if (between !== Between.line && between !== Between.shortestTurn) {
    return (readingAt(list, between, t) as NumberForecast | undefined)?.value ?? null;
  }
  const i = firstAtOrAfter(list, t);
  const next = list[i];
  if (!next || next.value === null) return null;
  if (next.time === t) return between === Between.shortestTurn ? compass(next.value) : next.value;
  const prev = list[i - 1];
  if (!prev || prev.value === null || next.time - prev.time > MAX_GAP) return null;
  const part = (t - prev.time) / (next.time - prev.time);
  return between === Between.shortestTurn
    ? compass(prev.value + turn(prev.value, next.value) * part)
    : prev.value + (next.value - prev.value) * part;
}

export function categoryAt(set: ForecastSet, type: CategoryTypeId, t: Instant): Sky | Daylight | null {
  const list = listOf(set, type) as readonly CategoryForecast[];
  const found = readingAt(list, ForecastTypes[type].between, t) as CategoryForecast | undefined;
  if (found) return found.value;
  // Before the first sunrise it is night (and before a first sunset, day).
  const first = type === "daylight" ? list[0] : undefined;
  if (!first || first.value === null || t >= first.time) return null;
  return first.value === Daylight.day ? Daylight.night : Daylight.day;
}

export function trendAt(set: ForecastSet, type: NumberTypeId, t: Instant): Trend | null {
  const now = valueAt(set, type, t);
  const later = valueAt(set, type, (t + TREND_AHEAD) as Instant);
  if (now === null || later === null) return null;
  const { between, decimals } = ForecastTypes[type];
  const change = between === Between.shortestTurn ? turn(now, later) : later - now;
  if (Math.abs(change) < 0.5 / 10 ** decimals) return Trend.steady;
  return change > 0 ? Trend.rising : Trend.falling;
}

/** The first forecast strictly after `t` across the given types. */
export function nextOf(set: ForecastSet, types: readonly NumberTypeId[], t: Instant): NumberForecast | null {
  let best: NumberForecast | null = null;
  for (const type of types) {
    const list = listOf(set, type) as readonly NumberForecast[];
    // Instants are whole milliseconds, so t + 1 means "strictly after t".
    const found = list[firstAtOrAfter(list, t + 1)];
    if (found && (!best || found.time < best.time)) best = found;
  }
  return best;
}

/** Readings with start ≤ time < end, for charts and tables. */
export function forecastsIn(set: ForecastSet, type: ForecastTypeId, timeRange: TimeRange): readonly Forecast[] {
  const list = listOf(set, type);
  return list.slice(firstAtOrAfter(list, timeRange.start), firstAtOrAfter(list, timeRange.end));
}
