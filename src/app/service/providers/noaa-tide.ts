// NOAA tide predictions, fetched and parsed at build time only (docs/system-design.md §4.1).
import { dayKeyOf, dayRange, fromUtcText, MINUTE } from "../../model/time.ts";
import type { DayKey, NumberForecast, Provider, TideDayFile, TimeRange } from "../../model/types.ts";

export type NoaaKind = "curve" | "hilo";

const BASE =
  "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=9414523&product=predictions" +
  "&datum=MLLW&units=english&time_zone=gmt&format=json";
const INTERVAL: Record<NoaaKind, string> = { curve: "15", hilo: "hilo" };
const DAY = 24 * 60 * MINUTE;
const CHUNK = 31 * DAY;
const TIMEOUT = 30_000;
const BACKOFF = [5_000, 15_000]; // one wait before each retry: 3 tries in all

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

function fail(what: string): never {
  throw new Error(`parse: ${what}`);
}

/** One NOAA answer → tide readings (curve) or published high and low tides (hilo). */
export function parseNoaa(raw: unknown, kind: NoaaKind): NumberForecast[] {
  if (!isObject(raw)) fail("NOAA answer is not an object");
  const { predictions, error } = raw;
  if (!Array.isArray(predictions)) {
    fail(isObject(error) ? `NOAA error: ${String(error["message"])}` : "predictions missing");
  }
  return predictions.map((p: unknown, i) => {
    if (!isObject(p)) fail(`prediction ${i} is not an object`);
    const { t, v, type } = p;
    const time = typeof t === "string" ? fromUtcText(t) : null;
    if (time === null) fail(`prediction ${i}: bad t`);
    const value = typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isFinite(value)) fail(`prediction ${i}: v is not a number`);
    if (kind === "hilo" && type !== "H" && type !== "L") fail(`prediction ${i}: type is not H or L`);
    return {
      type: kind === "curve" ? "tide" : type === "H" ? "highTide" : "lowTide",
      time,
      value: Math.round(value * 1000) / 1000,
      unit: "feet",
      source: "noaa",
    };
  });
}

/** "20261231%2008:00" (UTC), as NOAA's begin_date and end_date take it. */
const noaaDate = (ms: number): string => {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}%20${iso.slice(11, 16)}`;
};

interface Deps {
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<unknown>;
}

export class NoaaTideProvider implements Provider {
  readonly source = "noaa";
  readonly #fetch: typeof fetch;
  readonly #sleep: (ms: number) => Promise<unknown>;

  constructor({ fetch: fetcher = fetch, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }: Deps = {}) {
    this.#fetch = fetcher;
    this.#sleep = sleep;
  }

  /** Every reading and high/low in `timeRange`, sorted by time. All or nothing: any lost chunk throws. */
  async load(timeRange: TimeRange, signal: AbortSignal): Promise<readonly NumberForecast[]> {
    const out: NumberForecast[] = [];
    for (let start: number = timeRange.start; start < timeRange.end; start += CHUNK) {
      const end = Math.min(start + CHUNK, timeRange.end);
      for (const kind of ["curve", "hilo"] as const) {
        // NOAA's end_date is inclusive; ours is not.
        const url = `${BASE}&interval=${INTERVAL[kind]}&begin_date=${noaaDate(start)}&end_date=${noaaDate(end - MINUTE)}`;
        const found = parseNoaa(await this.#getJson(url, signal), kind);
        if (found.length === 0 && end - start >= DAY) fail(`no predictions from ${url}`);
        out.push(...found);
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  /** Retries what can pass by itself (network, timeout, 5xx, a non-JSON page); the rest throws at once. */
  async #getJson(url: string, signal: AbortSignal): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      let failure: unknown;
      try {
        const res = await this.#fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) });
        if (res.ok) return (await res.json()) as unknown;
        failure = new Error(`NOAA HTTP ${res.status}`);
        if (res.status < 500) attempt = BACKOFF.length; // our request is wrong: retrying won't help
      } catch (cause) {
        failure = cause;
      }
      const wait = BACKOFF[attempt];
      if (wait === undefined || signal.aborted) throw new Error(`NOAA request failed: ${url}`, { cause: failure });
      await this.#sleep(wait);
    }
  }
}

/**
 * Readings → one file per Pacific day, each ending at the next day's 00:00. Days the tide readings
 * don't span end to end are left out; a gap inside the span throws.
 */
export function toDayFiles(forecasts: readonly NumberForecast[]): TideDayFile[] {
  const sorted = [...forecasts].sort((a, b) => a.time - b.time);
  const byDay = new Map<DayKey, NumberForecast[]>();
  for (const f of sorted) {
    const day = dayKeyOf(f.time);
    const own = byDay.get(day);
    if (own) own.push(f);
    else byDay.set(day, [f]);
  }
  const tides = sorted.filter((f) => f.type === "tide");
  const first = tides[0];
  const last = tides.at(-1);
  const files: TideDayFile[] = [];
  for (const [day, own] of byDay) {
    const { start, end } = dayRange(day, 1);
    if (!first || !last || start < first.time || end > last.time) continue;
    const midnight = (byDay.get(dayKeyOf(end)) ?? []).filter((f) => f.type === "tide" && f.time === end);
    const inDay = [...own, ...midnight];
    const found = inDay.filter((f) => f.type === "tide").length;
    const expected = (end - start) / (15 * MINUTE) + 1;
    if (found !== expected) throw new Error(`tide ${day}: ${found} readings, expected ${expected}`);
    files.push({ v: 1, day, forecasts: inDay });
  }
  return files;
}
