// Selectors and view models (docs/system-design.md §5.2–5.3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CategoryValue } from "../../src/app/model/enums.ts";
import { ForecastTypes } from "../../src/app/model/forecast-types.ts";
import type { CategoryTypeId, NumberTypeId } from "../../src/app/model/forecast-types.ts";
import { asInstant, dayRange, MINUTE, parseDayKey } from "../../src/app/model/time.ts";
import type { CategoryForecast, Forecast, ForecastSet, Instant, NumberForecast, SourceStatus } from "../../src/app/model/types.ts";
import { parseOpenMeteo } from "../../src/app/service/providers/open-meteo.ts";
import { init, moveCursor, pickDate } from "../../src/app/viewmodel/actions.ts";
import {
  selectChart, selectCursor, selectHeroMetrics, selectSelection, selectSources, selectTideTable,
} from "../../src/app/viewmodel/selectors.ts";

const today = parseDayKey("2026-12-31")!;
const midnight = dayRange(today, 1).start;
/** An instant on 2026-12-31 (Pacific); hours past 23 reach into later days. */
const at = (h: number, m = 0): Instant => asInstant(midnight + (h * 60 + m) * MINUTE);
const num = (type: NumberTypeId, time: Instant, value: number | null): NumberForecast =>
  ({ type, time, value, unit: ForecastTypes[type].unit, source: ForecastTypes[type].source });
const cat = (type: CategoryTypeId, time: Instant, value: CategoryValue): CategoryForecast =>
  ({ type, time, value, source: ForecastTypes[type].source });

const fresh: SourceStatus = { state: "fresh", fetchedAt: at(7, 42) };
const forecasts: ForecastSet["forecasts"] = {
  tide: [num("tide", at(15), 2.5), num("tide", at(15, 15), 2.9), num("tide", at(15, 30), 3.3), num("tide", at(24), 1), num("tide", at(24, 15), 1.2)],
  highTide: [num("highTide", at(6, 28), 8.1), num("highTide", at(19, 4), 5.84)],
  lowTide: [num("lowTide", at(13, 2), 1.2)],
  wind: [num("wind", at(15), 5), num("wind", at(16), 5)],
  windGust: [num("windGust", at(15), 7), num("windGust", at(16), 7)],
  windDirection: [num("windDirection", at(0), 88), num("windDirection", at(24), 88)],
  temperature: [num("temperature", at(15), 55.4), num("temperature", at(16), 55.4)],
  precipitationChance: [num("precipitationChance", at(16), 20)],
  precipitationAmount: [num("precipitationAmount", at(16), 0.6)],
  sky: [cat("sky", at(16), "partlyCloudy")],
  daylight: [cat("daylight", at(7, 23), "day"), cat("daylight", at(17), "night")],
};
const set: ForecastSet = { forecasts, status: { noaa: fresh, openMeteo: fresh } };
const state = moveCursor(init(at(15, 15)), at(15, 15));

test("selectors: hero metrics format value, unit, trend, detail and status", () => {
  const rows = selectHeroMetrics(state, set);
  assert.deepEqual(rows[0], {
    icon: "wave", status: { state: "fresh" }, trend: "rising",
    sourceUrl: "https://tidesandcurrents.noaa.gov/stationhome.html?id=9414523",
    text: { label: "Tide", value: "2.9", unit: "\u2009ft", detail: "Next high 7:04 PM · 5.8\u2009ft" },
  });
  assert.deepEqual(rows.map((r) => [r.text.label, r.text.value, r.text.unit]).slice(1), [
    ["Wind", "5", "\u2009kt"], ["Gusts", "7", "\u2009kt"], ["Direction", "E", ""], ["Temperature", "55", "°F"],
    ["Chance of rain", "20", "%"], ["Rain", "0.60", "\u2009in"], ["Sky", "Partly cloudy", ""], ["Daylight", "Day", ""],
  ]);
  assert.equal(rows[8]!.text.detail, "Sunrise 7:23 AM · Sunset 5:00 PM");
  assert.equal(selectHeroMetrics(state, set), rows, "same inputs, same result");
  const empty = selectHeroMetrics(state, { ...set, forecasts: {} }, ["tide", "sky"]);
  assert.deepEqual(empty.map((r) => r.text), [
    { label: "Tide", value: "—", unit: "", reason: "No forecast for this time" },
    { label: "Sky", value: "—", unit: "", reason: "No forecast for this time" },
  ]);

  const cursor = selectCursor(state, set, ["tide", "wind", "windDirection"], at(15, 15));
  assert.equal(cursor.label, "3:15 PM");
  assert.equal(cursor.isNow, true);
  assert.equal(cursor.max, dayRange(today, 1).end - MINUTE);
  assert.equal(cursor.ariaValueText, "3:15 PM, tide 2.9 feet, wind 5 knots, direction E");
  const later = pickDate(state, parseDayKey("2027-01-01")!, at(15, 15));
  assert.equal(selectCursor(later, set, [], at(15, 15)).label, "Fri, Jan 1 · 3:15 PM");

  assert.deepEqual(selectSelection(state, at(15)), {
    startDay: "2026-12-31", days: 1, label: "Today · Thu, Dec 31", isToday: true,
    min: "2026-12-31", max: "2027-01-15", next: "2027-01-01",
  });
  const last = selectSelection(pickDate(state, parseDayKey("2027-01-15")!, at(15)), at(15));
  assert.deepEqual([last.label, last.prev, last.next], ["Fri, Jan 15", "2027-01-14", undefined]);
  assert.deepEqual(selectTideTable(state, set), {
    columns: ["Tide", "Time", "Height"], status: { state: "fresh" },
    rows: [["High", "6:28 AM", "8.1\u2009ft"], ["Low", "1:02 PM", "1.2\u2009ft"], ["High", "7:04 PM", "5.8\u2009ft"]],
  });
});

test("selectors: wind direction shows where it comes from, arrow points downwind", () => {
  const [row] = selectHeroMetrics(state, set, ["windDirection"]);
  assert.equal(row!.text.value, "E");
  assert.equal(row!.rotateDeg, 268);
  const north = { ...set, forecasts: { windDirection: [num("windDirection", at(15, 15), 350)] } };
  const [wrapped] = selectHeroMetrics(state, north, ["windDirection"]);
  assert.deepEqual([wrapped!.text.value, wrapped!.rotateDeg], ["N", 170]);
});

test("selectors: chart ignores the cursor; marks, night and now are inside the range", () => {
  const now = at(15, 15);
  const tide = selectChart("tide", state, set, now);
  assert.equal(selectChart("tide", moveCursor(state, at(9)), set, asInstant(now + 20_000)), tide);
  assert.equal(tide.title, "Tide · ft");
  assert.deepEqual(tide.series[0]!.points.map((p) => p[0]), [at(15), at(15, 15), at(15, 30), at(24)]);
  assert.deepEqual(tide.marks.map((m) => m.label), ["High · 6:28 AM · 8.1\u2009ft", "Low · 1:02 PM · 1.2\u2009ft", "High · 7:04 PM · 5.8\u2009ft"]);
  assert.deepEqual(tide.night, [{ start: at(0), end: at(7, 23) }, { start: at(17), end: at(24) }]);
  assert.deepEqual(tide.yRange, [-2, 10]);
  assert.equal(tide.now, now);

  const wind = selectChart("wind", state, set, now);
  assert.deepEqual(wind.arrows!.map((a) => a.t), [0, 3, 6, 9, 12, 15, 18, 21].map((h) => at(h)));
  assert.ok(wind.arrows!.every((a) => a.rotateDeg === 268));
  assert.deepEqual(selectChart("precipitation", state, set, now).yRange, [0, 0.6]);

  const tomorrow = pickDate(state, parseDayKey("2027-01-01")!, now);
  const next = selectChart("tide", tomorrow, set, now);
  assert.equal(next.now, undefined);
  assert.deepEqual(next.marks, []);

  // The real Open-Meteo answer.
  const raw: unknown = JSON.parse(readFileSync(new URL("../fixtures/open-meteo-2026-12-31.json", import.meta.url), "utf8"));
  const grouped: Partial<Record<Forecast["type"], Forecast[]>> = {};
  for (const f of parseOpenMeteo(raw)) (grouped[f.type] ??= []).push(f);
  const real: ForecastSet = { forecasts: grouped, status: set.status };
  const realWind = selectChart("wind", state, real, now);
  assert.equal(realWind.series[0]!.points.length, 97);
  assert.equal(realWind.night.length, 2);
  assert.ok(selectHeroMetrics(state, real, ["wind", "temperature", "sky", "daylight"]).every((r) => r.text.value !== "—"));
});

test("selectors: stale, error and loading status notes", () => {
  const notes = (noaa: SourceStatus, openMeteo: SourceStatus) =>
    selectSources({ forecasts, status: { noaa, openMeteo } }).map((s) => s.status);
  assert.deepEqual(notes({ state: "loading" }, { state: "stale", fetchedAt: at(7, 42) }), [
    { state: "loading", note: "Loading…" }, { state: "stale", note: "as of 7:42 AM" },
  ]);
  assert.deepEqual(notes({ state: "error", error: "http" }, { state: "error", error: "offline" }), [
    { state: "error", note: "Couldn't load tides" }, { state: "error", note: "Couldn't load forecast" },
  ]);
  const kept: ForecastSet = { forecasts, status: { noaa: { state: "error", error: "timeout", fetchedAt: at(7, 42) }, openMeteo: fresh } };
  const [row] = selectHeroMetrics(state, kept, ["tide"]);
  assert.equal(row!.text.value, "2.9");
  assert.deepEqual(row!.status, { state: "stale", note: "Couldn't refresh · as of 7:42 AM" });
  assert.deepEqual(selectTideTable(state, kept).status, row!.status);
});

test("selectors: hero containers with different metrics keep their own cached result", () => {
  const tideIds = ["tide"] as const;
  const windIds = ["wind", "windGust"] as const;
  const first = selectHeroMetrics(state, set, tideIds);
  selectHeroMetrics(state, set, windIds);
  assert.equal(selectHeroMetrics(state, set, tideIds), first);
});

test('selectors: empty range says "No forecast for this date"', () => {
  const now = at(15, 15);
  const none = { state: "fresh", note: "No forecast for this date" };
  const far = pickDate(state, parseDayKey("2027-01-05")!, now);
  for (const id of ["tide", "wind", "temperature", "precipitation"] as const) {
    assert.deepEqual(selectChart(id, far, set, now).status, none, id);
  }
  assert.deepEqual(selectTideTable(far, set).status, none);
  assert.deepEqual(selectChart("tide", state, set, now).status, { state: "fresh" });
  // A source that isn't fresh keeps its own note.
  const stale: ForecastSet = { forecasts, status: { noaa: { state: "stale", fetchedAt: at(7, 42) }, openMeteo: fresh } };
  assert.equal(selectTideTable(far, stale).status.note, "as of 7:42 AM");
});
