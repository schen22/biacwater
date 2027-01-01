// Tide day files written at build, read in the browser (docs/system-design.md §3.5, §4.1).
import { LoadError } from "../../model/enums.ts";
import { dayKeyOf, dayRange } from "../../model/time.ts";
import type { DayKey, NumberForecast, Provider, TimeRange } from "../../model/types.ts";

/** The files already hold finished Forecast objects, so only the schema version is checked. */
export function readTideFile(raw: unknown): NumberForecast[] {
  const file = raw as { v?: unknown; forecasts?: unknown } | null;
  if (file?.v !== 1 || !Array.isArray(file.forecasts)) throw new Error("parse: not a v1 tide day file");
  return file.forecasts as NumberForecast[];
}

/** What went wrong with a request. `signal` is the one the request was given. */
export function loadErrorOf(error: unknown, signal: AbortSignal): LoadError {
  if (signal.aborted) return LoadError.timeout;
  if (error instanceof TypeError) return LoadError.offline; // fetch rejects with TypeError
  const isParse = error instanceof SyntaxError || (error instanceof Error && error.message.startsWith("parse"));
  return isParse ? LoadError.parse : LoadError.http;
}

export interface TideDays {
  readonly forecasts: readonly NumberForecast[];
  /** Days that gave nothing (404 included), and why. Every other requested day loaded. */
  readonly failed: ReadonlyMap<DayKey, LoadError>;
}

export interface TideFileProvider extends Provider {
  /** The days in `timeRange`, then the next one (for "next high/low" and trend late in the day). */
  daysFor(timeRange: TimeRange): DayKey[];
  /** Never rejects: one bad day doesn't lose the others. */
  loadDays(days: readonly DayKey[], signal: AbortSignal): Promise<TideDays>;
}

interface Options {
  readonly fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>;
  readonly baseUrl?: string;
}

export function createTideFileProvider({ fetch, baseUrl = "/data/tide/" }: Options): TideFileProvider {
  function daysFor(timeRange: TimeRange): DayKey[] {
    const days: DayKey[] = [];
    let day = dayKeyOf(timeRange.start);
    for (let r = dayRange(day, 1); r.start < timeRange.end; r = dayRange(day, 1)) {
      days.push(day);
      day = dayKeyOf(r.end);
    }
    days.push(day);
    return days;
  }

  async function loadDays(days: readonly DayKey[], signal: AbortSignal): Promise<TideDays> {
    const failed = new Map<DayKey, LoadError>();
    const lists = await Promise.all(days.map(async (day) => {
      try {
        const response = await fetch(`${baseUrl}${day}.json`, { signal });
        if (!response.ok) throw new Error(`http: ${response.status}`);
        return readTideFile(await response.json());
      } catch (error) {
        failed.set(day, loadErrorOf(error, signal));
        return [];
      }
    }));
    return { forecasts: lists.flat(), failed };
  }

  return {
    source: "noaa",
    daysFor,
    loadDays,
    /** Rejects only if a day inside `timeRange` is missing; the extra next day is optional. */
    async load(timeRange, signal) {
      const days = daysFor(timeRange);
      const { forecasts, failed } = await loadDays(days, signal);
      for (const day of days.slice(0, -1)) {
        const error = failed.get(day);
        if (error) throw new Error(`${error}: tide file ${day}`);
      }
      return forecasts;
    },
  };
}
