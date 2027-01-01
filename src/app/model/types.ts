// Core types (docs/system-design.md §3.3).
import type { CategoryValue, LoadError, SourceId, UnitId } from "./enums.ts";
import type { CategoryTypeId, ForecastTypeId, NumberTypeId } from "./forecast-types.ts";

declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };

/** Epoch milliseconds. Created only by time.ts and the providers' parse functions. */
export type Instant = Brand<number, "Instant">;
/** A Pacific calendar day, "YYYY-MM-DD". Created only by dayKeyOf or a validated date-picker value. */
export type DayKey = Brand<string, "DayKey">;

/** End exclusive. Every query carries one. */
export interface TimeRange { readonly start: Instant; readonly end: Instant }
/** What the user picked. */
export interface Selection { readonly startDay: DayKey; readonly days: number }

export interface NumberForecast {
  readonly type: NumberTypeId;
  readonly time: Instant;
  readonly value: number | null;
  readonly unit: UnitId;
  readonly source: SourceId;
}
export interface CategoryForecast {
  readonly type: CategoryTypeId;
  readonly time: Instant;
  readonly value: CategoryValue | null;
  readonly source: SourceId;
}
export type Forecast = NumberForecast | CategoryForecast;

export type SourceStatus =
  | { readonly state: "loading" }
  | { readonly state: "fresh" | "stale"; readonly fetchedAt: Instant }
  | { readonly state: "error"; readonly error: LoadError; readonly fetchedAt?: Instant };

/** Immutable: the service replaces it, never edits it. Each list is sorted by time. */
export interface ForecastSet {
  readonly forecasts: Partial<Record<ForecastTypeId, readonly Forecast[]>>;
  readonly status: Readonly<Record<SourceId, SourceStatus>>;
}

/** /data/tide/<day>.json — written at build, read by TideFileProvider (§3.5). */
export interface TideDayFile {
  readonly v: 1;
  readonly day: DayKey;
  readonly forecasts: readonly NumberForecast[];
}

export interface Provider {
  readonly source: SourceId;
  load(timeRange: TimeRange, signal: AbortSignal): Promise<readonly Forecast[]>;
}
