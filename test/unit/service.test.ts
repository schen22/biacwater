// WeatherService and its cache (docs/system-design.md §4.2, §4.3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCache } from "../../src/app/service/cache.ts";
import { createWeatherService } from "../../src/app/service/weather-service.ts";
import { createTideFileProvider } from "../../src/app/service/providers/tide-file.ts";
import { asInstant, dayRange, MINUTE, parseDayKey } from "../../src/app/model/time.ts";
import type { DayKey, Forecast, ForecastSet, NumberForecast, Provider } from "../../src/app/model/types.ts";

const day = (s: string) => parseDayKey(s) as DayKey;
const today = dayRange(day("2026-12-31"), 1);
const T0 = asInstant(today.start + 15 * 60 * MINUTE);

const wind = (time: number, value: number): NumberForecast =>
  ({ type: "wind", time: asInstant(time), value, unit: "knots", source: "openMeteo" });
const tide = (time: number): NumberForecast =>
  ({ type: "tide", time: asInstant(time), value: 1, unit: "feet", source: "noaa" });
const values = (set: ForecastSet) => set.forecasts.wind?.map((f) => f.value);

function fakeStorage(): Pick<Storage, "getItem" | "setItem"> {
  const items = new Map<string, string>();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
}

interface Setup {
  openMeteo?: (signal: AbortSignal) => Promise<readonly Forecast[]>;
  missing?: string[];
  storage?: Pick<Storage, "getItem" | "setItem">;
}

function setup({ openMeteo = async () => [wind(T0, 5)], missing = [], storage = fakeStorage() }: Setup = {}) {
  const clock = { now: T0 };
  const now = () => clock.now;
  const calls = { openMeteo: 0, tide: [] as string[] };
  const weather: Provider = { source: "openMeteo", load: (_range, signal) => { calls.openMeteo++; return openMeteo(signal); } };
  const noaa = createTideFileProvider({
    fetch: async (url) => {
      const name = url.slice(-15, -5);
      calls.tide.push(name);
      if (missing.includes(name)) return new Response("", { status: 404 });
      const r = dayRange(day(name), 1);
      return Response.json({ v: 1, day: name, forecasts: [tide(r.start), tide(r.end)] }); // shares 00:00
    },
  });
  const cache = createCache(storage, now);
  const service = createWeatherService({ providers: { openMeteo: weather, noaa }, cache, now, timeoutMs: 20 });
  const seen: ForecastSet[] = [];
  return { service, cache, clock, calls, seen, storage, onUpdate: (set: ForecastSet) => void seen.push(set) };
}

const never = (signal: AbortSignal) => new Promise<never>((_, reject) => {
  signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
});

test("service: fresh cache skips fetch; stale paints then refetches; timeout → error; failure keeps stale", async () => {
  const fresh = setup();
  fresh.cache.set("openMeteo", [wind(T0, 3)], asInstant(T0 - 29 * MINUTE));
  const a = await fresh.service.load(today, fresh.onUpdate);
  assert.equal(fresh.calls.openMeteo, 0);
  assert.deepEqual([values(a), a.status.openMeteo.state], [[3], "fresh"]);

  const stale = setup();
  stale.cache.set("openMeteo", [wind(T0, 3)], asInstant(T0 - 31 * MINUTE));
  const b = await stale.service.load(today, stale.onUpdate);
  assert.equal(stale.calls.openMeteo, 1);
  assert.deepEqual([values(stale.seen[0]!), stale.seen[0]!.status.openMeteo.state], [[3], "stale"]);
  assert.deepEqual([values(b), b.status.openMeteo], [[5], { state: "fresh", fetchedAt: T0 }]);
  assert.equal(stale.cache.get("openMeteo")!.fetchedAt, T0);

  const slow = setup({ openMeteo: never });
  const c = await slow.service.load(today, slow.onUpdate);
  assert.deepEqual(c.status.openMeteo, { state: "error", error: "timeout" });

  const failing = setup({ openMeteo: async () => { throw new TypeError("failed to fetch"); } });
  failing.cache.set("openMeteo", [wind(T0, 3)], asInstant(T0 - 60 * MINUTE));
  const d = await failing.service.load(today, failing.onUpdate);
  assert.deepEqual([values(d), d.status.openMeteo], [[3], { state: "stale", fetchedAt: T0 - 60 * MINUTE }]);
});

test("service: error kinds; an errored provider is retried by the next load", async () => {
  for (const [thrown, kind] of [
    [new TypeError("x"), "offline"], [new Error("http: 500"), "http"],
    [new Error("parse: bad"), "parse"], [new SyntaxError("bad json"), "parse"],
  ] as const) {
    let fail = true;
    const s = setup({ openMeteo: async () => { if (fail) throw thrown; return [wind(T0, 5)]; } });
    const a = await s.service.load(today, s.onUpdate);
    assert.deepEqual(a.status.openMeteo, { state: "error", error: kind });
    fail = false;
    const b = await s.service.load(today, s.onUpdate);
    assert.equal(b.status.openMeteo.state, "fresh");
    assert.equal(s.calls.openMeteo, 2);
  }
});

test("service: cache ignores old, unreadable and wrong-version entries and swallows storage errors", async () => {
  const storage = fakeStorage();
  const cache = createCache(storage, () => T0);
  assert.equal(cache.get("openMeteo"), null);
  cache.set("openMeteo", [wind(T0, 1)], asInstant(T0 - 24 * 60 * MINUTE));
  assert.equal(cache.get("openMeteo")!.state, "stale");
  cache.set("openMeteo", [wind(T0, 1)], asInstant(T0 - 24 * 60 * MINUTE - 1));
  assert.equal(cache.get("openMeteo"), null);
  for (const bad of ["{", "null", JSON.stringify({ v: 1, fetchedAt: T0, forecasts: [] }), JSON.stringify({ v: 2, fetchedAt: T0 })]) {
    storage.setItem("biacwater:v2:openMeteo", bad);
    assert.equal(cache.get("openMeteo"), null, bad);
  }

  const blocked = () => { throw new Error("blocked"); };
  const s = setup({ storage: { getItem: blocked, setItem: blocked } });
  const set = await s.service.load(today, s.onUpdate);
  assert.equal(set.status.openMeteo.state, "fresh");
});

test("service: load(timeRange) fetches only tide days not yet loaded; Open-Meteo once", async () => {
  const s = setup();
  await s.service.load(today, s.onUpdate);
  assert.deepEqual(s.calls.tide, ["2026-12-31", "2027-01-01"]);
  await s.service.load(dayRange(day("2026-12-31"), 3), s.onUpdate);
  assert.deepEqual(s.calls.tide.slice(2), ["2027-01-02", "2027-01-03"]);
  await s.service.load(today, s.onUpdate);
  assert.equal(s.calls.tide.length, 4);
  assert.equal(s.calls.openMeteo, 1);

  s.clock.now = asInstant(T0 + 30 * MINUTE); // Open-Meteo has turned stale
  await s.service.load(today, s.onUpdate);
  assert.equal(s.calls.openMeteo, 2);
  assert.equal(s.calls.tide.length, 4);
});

test("service: overlapping loads and prefetch share requests", async () => {
  const s = setup();
  const range = dayRange(day("2026-12-31"), 3);
  const first = s.service.load(today, s.onUpdate);
  s.service.prefetch(range);
  s.service.prefetch(range);
  const second = await s.service.load(range, s.onUpdate);
  await first;
  assert.equal(s.calls.openMeteo, 1);
  assert.equal(s.calls.tide.length, 4);
  assert.deepEqual([second.status.noaa.state, second.status.openMeteo.state], ["fresh", "fresh"]);
});

test("service: prefetch fills tide days without marking the view loading", async () => {
  const s = setup();
  await s.service.load(today, s.onUpdate);
  const updates = s.seen.length;
  s.service.prefetch(dayRange(day("2026-12-31"), 16));
  assert.equal(s.service.current().status.noaa.state, "fresh");
  const range = dayRange(day("2027-01-05"), 1);
  const set = await s.service.load(range, s.onUpdate);
  assert.equal(s.calls.tide.length, 17);
  assert.equal(set.status.noaa.state, "fresh");
  assert.ok(s.seen.slice(updates).every((u) => u.status.openMeteo.state === "fresh"));
});

test("service: merge drops duplicate (type, time) readings and keeps lists sorted", async () => {
  let value = 5;
  const s = setup({ openMeteo: async () => [wind(T0 + MINUTE, value), wind(T0, value)] });
  await s.service.load(dayRange(day("2027-01-01"), 1), s.onUpdate); // later day first
  const set = await s.service.load(today, s.onUpdate);
  const times = set.forecasts.tide!.map((f) => f.time);
  assert.equal(times.length, 4); // four midnights from three files that share two of them
  assert.deepEqual(times, [...new Set(times)].sort((a, b) => a - b));
  assert.deepEqual(values(set), [5, 5]);

  value = 7; // a refetch replaces the old readings
  s.clock.now = asInstant(T0 + 31 * MINUTE);
  const next = await s.service.load(today, s.onUpdate);
  assert.deepEqual(values(next), [7, 7]);
  assert.deepEqual(next.forecasts.wind!.map((f) => f.time), [T0, T0 + MINUTE]);
  assert.equal(next.forecasts.tide, set.forecasts.tide);
});

test("service: only providers that fetch are marked loading; identity unchanged when nothing changes", async () => {
  const s = setup();
  const pending = s.service.load(today, s.onUpdate);
  assert.deepEqual(s.seen[0]!.status, { openMeteo: { state: "loading" }, noaa: { state: "loading" } });
  const first = await pending;

  const updates = s.seen.length;
  assert.equal(await s.service.load(today, s.onUpdate), first);
  assert.equal(s.service.current(), first);
  assert.equal(s.seen.length, updates);

  const more = s.service.load(dayRange(day("2027-01-05"), 1), s.onUpdate);
  const marked = s.seen.at(-1)!;
  assert.equal(marked.status.noaa.state, "loading");
  assert.equal(marked.status.openMeteo, first.status.openMeteo);
  assert.equal(marked.forecasts, first.forecasts);
  await more;
});

test("service: a missing tide day outside the view does not set error", async () => {
  const s = setup({ missing: ["2027-01-01"] });
  const a = await s.service.load(today, s.onUpdate);
  assert.equal(a.status.noaa.state, "fresh");
  const b = await s.service.load(dayRange(day("2027-01-01"), 1), s.onUpdate);
  assert.deepEqual(b.status.noaa, { state: "error", error: "http" });
  const c = await s.service.load(today, s.onUpdate);
  assert.equal(c.status.noaa.state, "fresh");
});

test("service: after a quiet prefetch, the next load still delivers the prefetched days", async () => {
  const s = setup();
  await s.service.load(today, s.onUpdate);
  s.service.prefetch(dayRange(day("2026-12-31"), 16));
  await new Promise((done) => setTimeout(done, 5)); // let the prefetch land silently
  const set = await s.service.load(dayRange(day("2027-01-01"), 4), s.onUpdate);
  assert.equal(s.seen.at(-1), set);
  assert.ok((s.seen.at(-1)?.forecasts.tide?.length ?? 0) > 2);
});
