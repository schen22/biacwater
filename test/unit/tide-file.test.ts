// Tide day files (docs/system-design.md §3.5, §4.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTideFileProvider, readTideFile } from "../../src/app/service/providers/tide-file.ts";
import { asInstant, dayRange, parseDayKey } from "../../src/app/model/time.ts";
import type { DayKey, TimeRange } from "../../src/app/model/types.ts";

const day = (s: string) => parseDayKey(s) as DayKey;
const signal = new AbortController().signal;
const reading = (time: number) => ({ type: "tide", time, value: 1, unit: "feet", source: "noaa" });

/** Serves a file for each listed day, 404 for the rest; records the URLs asked for. */
function fakeFetch(...present: string[]) {
  const urls: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    urls.push(url);
    const name = url.slice(url.lastIndexOf("/") + 1, -".json".length);
    if (!present.includes(name)) return new Response("", { status: 404 });
    return Response.json({ v: 1, day: name, forecasts: [reading(dayRange(day(name), 1).start)] });
  };
  return { urls, fetch };
}

test("tide file: readTideFile accepts v1 and rejects other shapes", () => {
  assert.deepEqual(readTideFile({ v: 1, day: "2026-12-31", forecasts: [reading(0)] }), [reading(0)]);
  for (const bad of [null, "x", [], {}, { v: 2, forecasts: [] }, { v: 1 }, { v: 1, forecasts: {} }]) {
    assert.throws(() => readTideFile(bad), /^Error: parse: /, JSON.stringify(bad));
  }
});

test("tide file: daysFor covers the range plus the next day (DST-safe)", () => {
  const { daysFor } = createTideFileProvider({ fetch: fakeFetch().fetch });
  assert.deepEqual(daysFor(dayRange(day("2027-03-14"), 1)), ["2027-03-14", "2027-03-15"]);
  assert.deepEqual(daysFor(dayRange(day("2027-11-07"), 1)), ["2027-11-07", "2027-11-08"]);
  assert.deepEqual(daysFor(dayRange(day("2026-12-31"), 2)), ["2026-12-31", "2027-01-01", "2027-01-02"]);
  const r = dayRange(day("2027-03-14"), 1);
  const late: TimeRange = { start: asInstant(r.end - 1), end: asInstant(r.end + 1) };
  assert.deepEqual(daysFor(late), ["2027-03-14", "2027-03-15", "2027-03-16"]);
});

test("tide file: load concatenates the day files; only a missing day inside the range rejects", async () => {
  const { urls, fetch } = fakeFetch("2026-12-31");
  const provider = createTideFileProvider({ fetch, baseUrl: "/t/" });
  const got = await provider.load(dayRange(day("2026-12-31"), 1), signal); // next day is 404
  assert.equal(got.length, 1);
  assert.deepEqual(urls, ["/t/2026-12-31.json", "/t/2027-01-01.json"]);
  await assert.rejects(provider.load(dayRange(day("2026-12-31"), 2), signal), /^Error: http: tide file 2027-01-01/);
});

test("tide file: loadDays keeps the good days and says why each other day failed", async () => {
  const answers: Record<string, () => Promise<Response>> = {
    "2027-01-01": async () => Response.json({ v: 1, forecasts: [reading(1)] }),
    "2027-01-02": async () => new Response("<html>"),
    "2027-01-03": async () => { throw new TypeError("failed to fetch"); },
    "2027-01-04": async () => new Response("", { status: 500 }),
  };
  const provider = createTideFileProvider({ fetch: (url) => answers[url.slice(-15, -5)]!() });
  const got = await provider.loadDays(Object.keys(answers).map(day), signal);
  assert.equal(got.forecasts.length, 1);
  assert.deepEqual([...got.failed].sort(), [["2027-01-02", "parse"], ["2027-01-03", "offline"], ["2027-01-04", "http"]]);
});
