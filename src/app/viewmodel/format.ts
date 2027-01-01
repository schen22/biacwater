// Values → the strings and angles views show as-is (docs/system-design.md §5.2).
import { LoadState, Units } from "../model/enums.ts";
import type { SourceId } from "../model/enums.ts";
import { ForecastTypes } from "../model/forecast-types.ts";
import type { NumberTypeId } from "../model/forecast-types.ts";
import { dayKeyOf, formatTime } from "../model/time.ts";
import type { Instant, SourceStatus } from "../model/types.ts";
import { compassPoints, loadFailed, NO_VALUE, unitWords, words } from "./copy.ts";
import type { Status } from "./types.ts";

const MINUS = "\u2212";
const THIN_SPACE = "\u2009";

/** The number alone, to the type's decimals: "2.9", "−0.4"; null → "—". */
export function formatNumber(type: NumberTypeId, value: number | null): string {
  if (value === null) return NO_VALUE;
  const { decimals } = ForecastTypes[type];
  const text = value.toFixed(decimals);
  // Round first: a rounded zero has no sign (never "−0.0").
  return Number(text) === 0 ? (0).toFixed(decimals) : text.replace("-", MINUS);
}

export const unitSymbol = (type: NumberTypeId): string => Units[ForecastTypes[type].unit].symbol;

/** What follows a value, separator included: thin space before "ft" and "kt", none before "°F" and "%". */
export function unitSuffix(type: NumberTypeId): string {
  const symbol = unitSymbol(type);
  return /^[°%]/.test(symbol) ? symbol : `${THIN_SPACE}${symbol}`;
}

/** "5.8 ft"; null → a bare "—". */
export const withUnit = (type: NumberTypeId, value: number | null): string =>
  value === null ? NO_VALUE : `${formatNumber(type, value)}${unitSuffix(type)}`;

/** "2–9 kt", the unit once; one number when both ends read the same; "—" when there is no data. */
export function formatRange(type: NumberTypeId, low: number | null, high: number | null): string {
  if (low === null || high === null) return NO_VALUE;
  const from = formatNumber(type, low);
  return from === formatNumber(type, high) ? withUnit(type, high) : `${from}–${withUnit(type, high)}`;
}

/** The 16-point name of a direction in degrees. */
export const compassName = (degrees: number): string => compassPoints[Math.round(degrees / 22.5) % 16]!;

/** Wind is named for where it comes FROM; the arrow points where it goes. */
export const downwind = (degrees: number): number => (Math.round(degrees) + 180) % 360;

/** "2.9 feet", "1 knot", "no data"; `text` is a formatted number. */
export function spoken(type: NumberTypeId, text: string): string {
  if (text === NO_VALUE) return words.noData;
  const [one, many] = unitWords[ForecastTypes[type].unit];
  return `${text} ${text === "1" || text === `${MINUS}1` ? one : many}`;
}

/** A time that is not on today's (Pacific) date shows the date too. */
export const formatWhen = (t: Instant, now: Instant): string => formatTime(t, dayKeyOf(t) === dayKeyOf(now) ? "clock" : "full");

export function formatStatus(source: SourceId, status: SourceStatus, now: Instant): Status {
  const asOf = (t: Instant): string => `${words.asOf} ${formatWhen(t, now)}`;
  switch (status.state) {
    case "loading": return { state: LoadState.loading, note: words.loading };
    case "fresh": return { state: LoadState.fresh };
    case "stale": return { state: LoadState.stale, note: asOf(status.fetchedAt) };
    case "error":
      // Data from an earlier load stays on screen, marked stale.
      return status.fetchedAt === undefined
        ? { state: LoadState.error, note: loadFailed[source] }
        : { state: LoadState.stale, note: `${words.couldntRefresh} · ${asOf(status.fetchedAt)}` };
  }
}
