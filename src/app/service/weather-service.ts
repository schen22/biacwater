// Loads, merges and reports the status of both sources (docs/system-design.md §4.2, §4.3).
import type { LoadError } from "../model/enums.ts";
import type { ForecastTypeId } from "../model/forecast-types.ts";
import type { DayKey, Forecast, ForecastSet, Instant, Provider, SourceStatus, TimeRange } from "../model/types.ts";
import { FRESH_MS, type Cache } from "./cache.ts";
import { loadErrorOf, type TideFileProvider } from "./providers/tide-file.ts";

interface Options {
  readonly providers: { readonly openMeteo: Provider; readonly noaa: TideFileProvider };
  readonly cache: Cache;
  readonly now: () => Instant;
  readonly timeoutMs?: number;
}

export interface WeatherService {
  /** Call on every change of the viewed range; covered data is not fetched again. Also the retry. */
  load(timeRange: TimeRange, onUpdate: (set: ForecastSet) => void): Promise<ForecastSet>;
  /** Fetches the range's other tide days quietly (idle time). */
  prefetch(timeRange: TimeRange): void;
  current(): ForecastSet;
}

type Forecasts = ForecastSet["forecasts"];

/** Adds readings, one per (type, time), newest wins. Returns `old` itself if nothing differs. */
function merge(old: Forecasts, incoming: readonly Forecast[]): Forecasts {
  const byType = new Map<ForecastTypeId, Forecast[]>();
  for (const f of incoming) {
    const list = byType.get(f.type);
    if (list) list.push(f);
    else byType.set(f.type, [f]);
  }
  let merged = old;
  for (const [type, list] of byType) {
    const byTime = new Map((old[type] ?? []).map((f) => [f.time, f]));
    let changed = false;
    for (const f of list) {
      const had = byTime.get(f.time);
      if (had && had.value === f.value) continue;
      byTime.set(f.time, f);
      changed = true;
    }
    if (changed) merged = { ...merged, [type]: [...byTime.values()].sort((a, b) => a.time - b.time) };
  }
  return merged;
}

const sameStatus = (a: SourceStatus, b: SourceStatus): boolean =>
  a.state === b.state &&
  ("fetchedAt" in a ? a.fetchedAt : undefined) === ("fetchedAt" in b ? b.fetchedAt : undefined) &&
  ("error" in a ? a.error : undefined) === ("error" in b ? b.error : undefined);

export function createWeatherService({ providers, cache, now, timeoutMs = 5000 }: Options): WeatherService {
  const { openMeteo, noaa } = providers;
  let forecasts: Forecasts = {};
  let view: TimeRange | undefined;
  let set: ForecastSet = { forecasts, status: { openMeteo: { state: "loading" }, noaa: { state: "loading" } } };
  // The last set handed to onUpdate. prefetch changes `set` silently, so compare with this, not a snapshot.
  let delivered: ForecastSet | undefined;

  const weather: { fetchedAt?: Instant; error?: LoadError; pending?: Promise<void> | undefined } = {};
  // A tide day is in at most one of these.
  const loaded = new Map<DayKey, Instant>();
  const failed = new Map<DayKey, LoadError>();
  const pending = new Map<DayKey, Promise<void>>();

  const isFresh = () => weather.fetchedAt !== undefined && now() - weather.fetchedAt < FRESH_MS;

  function weatherStatus(): SourceStatus {
    const { fetchedAt, error } = weather;
    if (fetchedAt !== undefined) return { state: !error && isFresh() ? "fresh" : "stale", fetchedAt };
    return error && !weather.pending ? { state: "error", error } : { state: "loading" };
  }

  /** Judged on the days inside the viewed range only, not the extra next day. */
  function tideStatus(): SourceStatus {
    const days = view ? noaa.daysFor(view).slice(0, -1) : [];
    if (!days.length || days.some((d) => pending.has(d))) return { state: "loading" };
    const times = days.flatMap((d) => loaded.get(d) ?? []);
    const fetchedAt = times.length ? (Math.min(...times) as Instant) : undefined;
    const error = days.map((d) => failed.get(d)).find((e) => e !== undefined);
    if (error) return fetchedAt === undefined ? { state: "error", error } : { state: "error", error, fetchedAt };
    return times.length === days.length && fetchedAt !== undefined ? { state: "fresh", fetchedAt } : { state: "loading" };
  }

  /** Replaces `set` only if something differs; unchanged parts keep their identity. */
  function refresh(): ForecastSet {
    const next = { openMeteo: weatherStatus(), noaa: tideStatus() };
    const openSame = sameStatus(set.status.openMeteo, next.openMeteo);
    const noaaSame = sameStatus(set.status.noaa, next.noaa);
    if (forecasts === set.forecasts && openSame && noaaSame) return set;
    const status = openSame && noaaSame ? set.status : {
      openMeteo: openSame ? set.status.openMeteo : next.openMeteo,
      noaa: noaaSame ? set.status.noaa : next.noaa,
    };
    set = { forecasts, status };
    return set;
  }

  function timeout(): { signal: AbortSignal; done: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return { signal: controller.signal, done: () => clearTimeout(timer) };
  }

  function readCache(): void {
    const entry = cache.get("openMeteo");
    if (!entry || (weather.fetchedAt !== undefined && entry.fetchedAt <= weather.fetchedAt)) return;
    forecasts = merge(forecasts, entry.forecasts);
    weather.fetchedAt = entry.fetchedAt;
    delete weather.error;
  }

  async function fetchWeather(timeRange: TimeRange): Promise<void> {
    const { signal, done } = timeout();
    try {
      const got = await openMeteo.load(timeRange, signal);
      const fetchedAt = now();
      forecasts = merge(forecasts, got);
      weather.fetchedAt = fetchedAt;
      delete weather.error;
      cache.set("openMeteo", got, fetchedAt);
    } catch (error) {
      weather.error = loadErrorOf(error, signal);
    } finally {
      done();
      weather.pending = undefined;
      refresh();
    }
  }

  function fetchTides(days: readonly DayKey[]): void {
    if (!days.length) return;
    const { signal, done } = timeout();
    const job = noaa.loadDays(days, signal).then((result) => {
      done();
      const fetchedAt = now();
      forecasts = merge(forecasts, result.forecasts);
      for (const day of days) {
        pending.delete(day);
        const error = result.failed.get(day);
        if (error) failed.set(day, error);
        else loaded.set(day, fetchedAt);
      }
      refresh();
    });
    for (const day of days) {
      failed.delete(day);
      pending.set(day, job);
    }
  }

  return {
    async load(timeRange, onUpdate) {
      const emit = () => {
        if (set !== delivered) onUpdate((delivered = set));
      };
      view = timeRange;

      if (!isFresh() && !weather.pending) {
        readCache();
        if (!isFresh()) weather.pending = fetchWeather(timeRange);
      }
      const days = noaa.daysFor(timeRange);
      fetchTides(days.filter((d) => !loaded.has(d) && !pending.has(d)));
      refresh();

      const jobs = new Set<Promise<void>>();
      if (weather.pending) jobs.add(weather.pending);
      for (const day of days) {
        const job = pending.get(day);
        if (job) jobs.add(job);
      }
      // First paint: what's covered or cached, with `loading` on what is still on its way.
      if (jobs.size) onUpdate((delivered = set));
      else emit();
      await Promise.all([...jobs].map((job) => job.then(emit)));
      return set;
    },

    prefetch(timeRange) {
      // Failed days wait for a load (the retry), so a view's error doesn't flip back to loading.
      fetchTides(noaa.daysFor(timeRange).filter((d) => !loaded.has(d) && !pending.has(d) && !failed.has(d)));
    },

    current: () => set,
  };
}
