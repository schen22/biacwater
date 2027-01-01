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
  fitRange, selectChart, selectCursor, selectDayStats, selectDaySummary, selectDayTable, selectHeroMetrics, selectSelection, selectSources, selectTideTable,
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
  windDirection: Array.from({ length: 25 }, (_, h) => num("windDirection", at(h), 88)), // hourly, no gaps
  temperature: [num("temperature", at(15), 55.4), num("temperature", at(16), 55.4)],
  precipitationChance: [num("precipitationChance", at(16), 20)],
  precipitationAmount: [num("precipitationAmount", at(16), 0.6)],
  sky: [cat("sky", at(16), "partlyCloudy")],
  daylight: [cat("daylight", at(7, 23), "day"), cat("daylight", at(17), "night")],
};
const set: ForecastSet = { forecasts, status: { noaa: fresh, openMeteo: fresh } };
const state = moveCursor(init(at(15, 15)), at(15, 15));

test("selectors: hero metrics format value, unit, trend, detail and status", () => {
  const rows = selectHeroMetrics(state, set, at(15, 15));
  assert.deepEqual(rows[0], {
    icon: "wave", status: { state: "fresh" }, trend: "rising",
    sourceUrl: "https://tidesandcurrents.noaa.gov/stationhome.html?id=9414523",
    text: { label: "Tide", value: "2.9", unit: "\u2009ft", detail: "Next high 7:04 PM · 5.8\u2009ft", trend: "Rising" },
  });
  assert.deepEqual(rows.map((r) => [r.text.label, r.text.value, r.text.unit]).slice(1), [
    ["Wind", "5", "\u2009kt"], ["Gusts", "7", "\u2009kt"], ["Direction", "E", ""], ["Temperature", "55", "°F"],
    ["Humidity", "—", ""], ["Chance of rain", "20", "%"], ["Rain", "0.60", "\u2009in"], ["Sky", "Partly cloudy", ""], ["Daylight", "Day", ""],
  ]);
  assert.equal(rows[9]!.text.detail, "Sunrise 7:23 AM · Sunset 5:00 PM");
  assert.equal(selectHeroMetrics(state, set, asInstant(at(15, 15) + 20_000)), rows, "same inputs, same result");
  const empty = selectHeroMetrics(state, { ...set, forecasts: {} }, at(15, 15), ["tide", "sky"]);
  assert.deepEqual(empty.map((r) => r.text), [
    { label: "Tide", value: "—", unit: "", reason: "No forecast for this time" },
    { label: "Sky", value: "—", unit: "", reason: "No forecast for this time" },
  ]);

  const cursor = selectCursor(state, set, ["tide", "wind", "windDirection"], at(15, 15));
  assert.equal(cursor.label, "3:15 PM");
  assert.equal(cursor.isNow, true);
  assert.equal(cursor.max, dayRange(today, 1).end - MINUTE);
  assert.equal(cursor.ariaValueText, "3:15 PM, tide 2.9 feet rising, wind 5 knots, direction E");
  const later = pickDate(state, parseDayKey("2027-01-01")!, at(15, 15));
  assert.equal(selectCursor(later, set, [], at(15, 15)).label, "Fri, Jan 1 · 3:15 PM");

  assert.deepEqual(selectSelection(state, at(15)), {
    startDay: "2026-12-31", days: 1, label: "Today · Thu, Dec 31", isToday: true,
    min: "2026-12-31", max: "2027-01-15", next: "2027-01-01",
  });
  const last = selectSelection(pickDate(state, parseDayKey("2027-01-15")!, at(15)), at(15));
  assert.deepEqual([last.label, last.prev, last.next], ["Fri, Jan 15", "2027-01-14", undefined]);
  assert.deepEqual(selectTideTable(state, set, at(15, 15)), {
    columns: ["Tide", "Time", "Height"], status: { state: "fresh" },
    rows: [["High", "6:28 AM", "8.1\u2009ft"], ["Low", "1:02 PM", "1.2\u2009ft"], ["High", "7:04 PM", "5.8\u2009ft"]],
  });
});

test("selectors: wind direction shows where it comes from, arrow points downwind", () => {
  const [row] = selectHeroMetrics(state, set, at(15, 15), ["windDirection"]);
  assert.equal(row!.text.value, "E");
  assert.equal(row!.rotateDeg, 268);
  const north = { ...set, forecasts: { windDirection: [num("windDirection", at(15, 15), 350)] } };
  const [wrapped] = selectHeroMetrics(state, north, at(15, 15), ["windDirection"]);
  assert.deepEqual([wrapped!.text.value, wrapped!.rotateDeg], ["N", 170]);
});

test("selectors: chart ignores the cursor; marks, night and now are inside the range", () => {
  const now = at(15, 15);
  const tide = selectChart("tide", state, set, now);
  assert.equal(selectChart("tide", moveCursor(state, at(9)), set, asInstant(now + 20_000)), tide);
  assert.equal(tide.title, "Tide · ft");
  assert.deepEqual(tide.series[0]!.points.map((p) => p[0]), [at(15), at(15, 15), at(15, 30), at(19, 45), at(24)]);
  assert.deepEqual(tide.marks.map((m) => m.label), ["High · 6:28 AM · 8.1\u2009ft", "Low · 1:02 PM · 1.2\u2009ft", "High · 7:04 PM · 5.8\u2009ft"]);
  assert.deepEqual(tide.night, [{ start: at(0), end: at(7, 23) }, { start: at(17), end: at(24) }]);
  assert.deepEqual(tide.yRange, [-2, 10]);
  assert.equal(tide.now, now);

  const wind = selectChart("wind", state, set, now);
  assert.deepEqual(wind.arrows!.map((a) => a.t), [0, 3, 6, 9, 12, 15, 18, 21].map((h) => at(h)));
  assert.ok(wind.arrows!.every((a) => a.rotateDeg === 268));
  assert.deepEqual(selectChart("precipitation", state, set, now).yRange, [0, 0.65]); // fitted: 0.6 in + pad, from 0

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
  assert.ok(selectHeroMetrics(state, real, now, ["wind", "temperature", "sky", "daylight"]).every((r) => r.text.value !== "—"));
});

test("selectors: stale, error and loading status notes", () => {
  const notes = (noaa: SourceStatus, openMeteo: SourceStatus) =>
    selectSources({ forecasts, status: { noaa, openMeteo } }, at(15, 15)).map((s) => s.status);
  assert.deepEqual(notes({ state: "loading" }, { state: "stale", fetchedAt: at(7, 42) }), [
    { state: "loading", note: "Loading…" }, { state: "stale", note: "as of 7:42 AM" },
  ]);
  assert.deepEqual(notes({ state: "error", error: "http" }, { state: "error", error: "offline" }), [
    { state: "error", note: "Couldn't load tides" }, { state: "error", note: "Couldn't load forecast" },
  ]);
  const kept: ForecastSet = { forecasts, status: { noaa: { state: "error", error: "timeout", fetchedAt: at(7, 42) }, openMeteo: fresh } };
  const [row] = selectHeroMetrics(state, kept, at(15, 15), ["tide"]);
  assert.equal(row!.text.value, "2.9");
  assert.deepEqual(row!.status, { state: "stale", note: "Couldn't refresh · as of 7:42 AM" });
  assert.deepEqual(selectTideTable(state, kept, at(15, 15)).status, row!.status);
});

test("selectors: hero containers with different metrics keep their own cached result", () => {
  const tideIds = ["tide"] as const;
  const windIds = ["wind", "windGust"] as const;
  const first = selectHeroMetrics(state, set, at(15, 15), tideIds);
  selectHeroMetrics(state, set, at(15, 15), windIds);
  assert.equal(selectHeroMetrics(state, set, at(15, 15), tideIds), first);
});

test('selectors: empty range says "No forecast for this date"', () => {
  const now = at(15, 15);
  const none = { state: "fresh", note: "No forecast for this date" };
  const far = pickDate(state, parseDayKey("2027-01-05")!, now);
  for (const id of ["tide", "wind", "temperature", "precipitation"] as const) {
    assert.deepEqual(selectChart(id, far, set, now).status, none, id);
  }
  assert.deepEqual(selectTideTable(far, set, at(15, 15)).status, none);
  assert.deepEqual(selectChart("tide", state, set, now).status, { state: "fresh" });
  // Cached (stale) data keeps its "as of" note beside the empty-date one (PRD failure conditions).
  const stale: ForecastSet = { forecasts, status: { noaa: { state: "stale", fetchedAt: at(7, 42) }, openMeteo: fresh } };
  assert.equal(selectTideTable(far, stale, at(15, 15)).status.note, "No forecast for this date · as of 7:42 AM");
});

test("selectors: stale note carries the date when not today", () => {
  const fetched: SourceStatus = { state: "stale", fetchedAt: at(-8, 12) };
  const old: ForecastSet = { forecasts, status: { noaa: fetched, openMeteo: { state: "error", error: "offline", fetchedAt: at(-8, 12) } } };
  assert.deepEqual(selectSources(old, at(15, 15)).map((s) => s.status.note), [
    "as of Wed, Dec 30 · 4:12 PM", "Couldn't refresh · as of Wed, Dec 30 · 4:12 PM",
  ]);
  // The same data read on the day it was fetched shows the clock alone.
  assert.equal(selectSources(old, at(-7))[0]!.status.note, "as of 4:12 PM");
  assert.equal(selectTideTable(state, old, at(15, 15)).status.note, "as of Wed, Dec 30 · 4:12 PM");
  assert.equal(selectChart("tide", state, old, at(15, 15)).status.note, "as of Wed, Dec 30 · 4:12 PM");
  assert.equal(selectHeroMetrics(state, old, at(15, 15), ["tide"])[0]!.status.note, "as of Wed, Dec 30 · 4:12 PM");
  assert.equal(selectCursor(state, old, ["tide"], at(15, 15)).rows[0]!.status.note, "as of Wed, Dec 30 · 4:12 PM");
});

test("selectors: chart never draws across a gap; ticks every 3 wall-clock hours", () => {
  const points = (...times: Instant[]) => {
    const data: ForecastSet = { ...set, forecasts: { temperature: times.map((t) => num("temperature", t, 55)) } };
    return selectChart("temperature", state, data, at(15, 15)).series[0]!.points;
  };
  // Two hours apart is still a line; more is a break at the midpoint.
  assert.deepEqual(points(at(9), at(11), at(14)), [[at(9), 55], [at(11), 55], [at(12, 30), null], [at(14), 55]]);
  // The reading past the end closes the line only within an hour of it.
  assert.deepEqual(points(at(23), at(25)), [[at(23), 55], [at(25), 55]]);
  assert.deepEqual(points(at(23), at(25, 1)), [[at(23), 55]]);

  const ticks = (day: string) =>
    selectChart("tide", pickDate(state, parseDayKey(day)!, at(15, 15)), set, at(15, 15)).ticks;
  const labels = ["12a", "3a", "6a", "9a", "12p", "3p", "6p", "9p"];
  assert.deepEqual(ticks("2026-12-31"), labels.map((label, i) => ({ t: at(3 * i), label })));
  // DST: the 23 h and 25 h days keep the same labels, an hour nearer or further from midnight.
  for (const [day, shift] of [["2027-03-14", -1], ["2027-11-07", 1]] as const) {
    const now = dayRange(parseDayKey(day)!, 1).start;
    const found = selectChart("tide", init(now), set, now).ticks;
    assert.deepEqual(found.map((t) => t.label), labels, day);
    assert.deepEqual(found.map((t) => (t.t - now) / (60 * MINUTE)), [0, 3, 6, 9, 12, 15, 18, 21].map((h) => h && h + shift), day);
  }
});

test("selectors: trend has words and is spoken", () => {
  const spokenTide = (values: [number, number]) => {
    const data: ForecastSet = { ...set, forecasts: { tide: [num("tide", at(15, 15), values[0]), num("tide", at(15, 30), values[1])] } };
    const cursor = selectCursor(state, data, ["tide"], at(15, 15));
    return [cursor.rows[0]!.text.trend, cursor.ariaValueText];
  };
  assert.deepEqual(spokenTide([2.9, 3.3]), ["Rising", "3:15 PM, tide 2.9 feet rising"]);
  assert.deepEqual(spokenTide([2.9, 2.5]), ["Falling", "3:15 PM, tide 2.9 feet falling"]);
  assert.deepEqual(spokenTide([2.9, 2.9]), ["Steady", "3:15 PM, tide 2.9 feet steady"]);
});

test("selectors: next tide after the selected day shows its date", () => {
  const late = moveCursor(state, at(23, 0));
  const lateSet: ForecastSet = { ...set, forecasts: { ...set.forecasts, highTide: [num("highTide", at(31, 4), 5.84)] } };
  const tide = selectHeroMetrics(late, lateSet, at(23, 0), ["tide"])[0];
  assert.match(tide?.text.detail ?? "", /^Next high Fri, Jan 1 · 7:04 AM/);
});

test("lookup: no value is made up across a gap longer than 2 h", () => {
  const gappy: ForecastSet = { ...set, forecasts: { ...forecasts, tide: [num("tide", at(10), 2), num("tide", at(14), 4)] } };
  const tide = selectHeroMetrics(moveCursor(state, at(12)), gappy, at(12), ["tide"])[0];
  assert.deepEqual([tide?.text.value, tide?.text.reason], ["—", "No forecast for this time"]);
});

test("selectors: temperature and rain ranges fit the day; tide and wind stay fixed", () => {
  const temp = { pad: 2, step: 5, minSpan: 10 };
  assert.deepEqual(fitRange([50.4, 55.2], temp), [45, 60]);
  assert.deepEqual(fitRange([52, 52.5], temp), [45, 60]); // a flat day is still ≥ 10 °F tall, on round steps
  const rain = { pad: 0.01, step: 0.05, minSpan: 0.1, floor: 0 };
  assert.deepEqual(fitRange([0, 0.02, 0.16], rain), [0, 0.2]);
  assert.deepEqual(fitRange([0, 0, 0], rain), [0, 0.1]); // a dry day doesn't magnify drizzle noise
  assert.deepEqual(selectChart("tide", state, set, at(15, 15)).yRange, [-2, 10]);
});

const dayReadings: ForecastSet["forecasts"] = {
  // 00:00 is the hour ending at the range start (yesterday's rain); 24:00 is today's last hour.
  precipitationAmount: [num("precipitationAmount", at(0), 1), num("precipitationAmount", at(10), 0.1), num("precipitationAmount", at(24), 0.14)],
  precipitationChance: [num("precipitationChance", at(0), 90), num("precipitationChance", at(10), 60), num("precipitationChance", at(11), null)],
  temperature: [num("temperature", at(5), 46), num("temperature", at(14), 55)],
  apparentTemperature: [num("apparentTemperature", at(5), 42), num("apparentTemperature", at(14), 54)],
  sky: [cat("sky", at(0), "thunder"), cat("sky", at(9), "cloudy"), cat("sky", at(10), "rain"), cat("sky", at(11), "unknown"), cat("sky", at(12), "clear")],
  wind: [num("wind", at(5), 2), num("wind", at(14), 9)],
  windGust: [num("windGust", at(5), 4), num("windGust", at(14), 19)],
  humidity: [num("humidity", at(3), 97), num("humidity", at(9), 80), num("humidity", at(15), 55), num("humidity", at(21), 90)],
  daylight: [cat("daylight", at(7, 23), "day"), cat("daylight", at(17), "night")],
};
const daySet: ForecastSet = { forecasts: dayReadings, status: set.status };

test("day stats: rain total, high/low, sunrise/sunset, feels like, most severe sky, wind range, max gust, daytime humidity range", () => {
  const range = dayRange(today, 1);
  const stats = selectDayStats(daySet, range);
  assert.deepEqual({ ...stats, rainTotal: Number(stats.rainTotal!.toFixed(2)) }, {
    rainTotal: 0.24, rainChanceMax: 60, tempHigh: 55, tempLow: 46, sunrise: at(7, 23), sunset: at(17), feelsHigh: 54, feelsLow: 42, sky: "rain",
    windMin: 2, windMax: 9, gustMax: 19, humidityMin: 55, humidityMax: 80,
  });
  assert.equal(selectDayStats(daySet, dayRange(today, 1)), stats, "memoised on the set and the range");
  const noSun = selectDayStats({ ...daySet, forecasts: { ...dayReadings, daylight: [] } }, range);
  assert.deepEqual([noSun.humidityMin, noSun.humidityMax], [55, 97], "whole range without sunrise or sunset");
  assert.deepEqual(selectDaySummary(state, daySet, at(15, 15)), {
    status: { state: "fresh" },
    items: [
      { label: "Rain", value: "0.24\u2009in" },
      { label: "High / low", value: "55°F / 46°F" },
      { label: "Feels like", value: "54°F / 42°F" },
      { label: "Sunrise / sunset", value: "7:23 AM / 5:00 PM" },
      { label: "Sky", value: "Rain" },
      { label: "Wind", value: "2–9\u2009kt" },
      { label: "Gusts", value: "to 19\u2009kt" },
      { label: "Humidity", value: "55–80%" },
    ],
  });
});

test("day stats: null for missing data; the hour ending at the range start is excluded", () => {
  const range = dayRange(today, 1);
  const edge: ForecastSet = {
    ...set,
    forecasts: {
      precipitationAmount: [num("precipitationAmount", at(0), 1)],
      precipitationChance: [num("precipitationChance", at(0), 90)],
      sky: [cat("sky", at(0), "thunder"), cat("sky", at(5), "unknown")],
    },
  };
  assert.deepEqual(selectDayStats(edge, range), {
    rainTotal: null, rainChanceMax: null, tempHigh: null, tempLow: null, sunrise: null, sunset: null, feelsHigh: null, feelsLow: null, sky: "unknown",
    windMin: null, windMax: null, gustMax: null, humidityMin: null, humidityMax: null,
  });
  const empty = selectDaySummary(state, { ...set, forecasts: {} }, at(15, 15));
  assert.deepEqual(empty.items.map((i) => i.value), Array(8).fill("—"));
  assert.deepEqual(empty.status, { state: "fresh", note: "No forecast for this date" });
});

test("selectors: chart summaries for temperature, rain and wind; none for tide", () => {
  const summary = (id: "temperature" | "precipitation" | "wind" | "tide", from: ForecastSet = daySet) =>
    selectChart(id, state, from, at(15, 15)).summary;
  assert.equal(summary("temperature"), "High 55°F · Low 46°F");
  assert.equal(summary("precipitation"), "Total 0.24\u2009in · chance up to 60%");
  assert.equal(summary("wind"), "2–9\u2009kt · gusts to 19\u2009kt");
  assert.equal(summary("tide"), undefined);
  const none = { ...set, forecasts: {} };
  assert.deepEqual([summary("temperature", none), summary("precipitation", none), summary("wind", none)], [undefined, undefined, undefined]);
});

const hourly = (type: NumberTypeId, value: (h: number) => number): NumberForecast[] =>
  Array.from({ length: 25 }, (_, h) => num(type, at(h), value(h)));
const tableSet: ForecastSet = {
  forecasts: {
    tide: hourly("tide", (h) => h / 2),
    highTide: [num("highTide", at(14, 15), 5.1)],
    lowTide: [num("lowTide", at(7), 0.4)],
    wind: hourly("wind", () => 7),
    windGust: hourly("windGust", (h) => (h === 5 ? 12 : h === 7 ? 20 : 9)),
    windDirection: hourly("windDirection", () => 90),
    temperature: hourly("temperature", (h) => 40 + h),
    // Stamped at the end of their hour: 10:00 belongs to the 7a row.
    precipitationAmount: hourly("precipitationAmount", (h) => (h === 10 ? 0.05 : 0)),
    precipitationChance: hourly("precipitationChance", (h) => (h === 10 ? 63 : 5)),
    sky: Array.from({ length: 25 }, (_, h) => cat("sky", at(h), "cloudy")),
  },
  status: set.status,
};

test("day table: six rows from 4a; last window ends at 9p; wall-clock across DST", () => {
  const { rows, title, columns } = selectDayTable(state, tableSet, at(15, 15));
  assert.equal(title, "Conditions every 3 hours");
  assert.deepEqual(columns, ["Time", "Tide", "Wind", "Temp", "Weather"]);
  assert.deepEqual(rows.map((r) => r.time), ["4a", "7a", "10a", "1p", "4p", "7p"]);
  assert.deepEqual(rows.map((r) => r.temp), [44, 47, 50, 53, 56, 59].map((t) => `${t}°F`));
  const late: ForecastSet = { ...tableSet, forecasts: { windGust: [num("windGust", at(20), 11), num("windGust", at(21), 30)] } };
  assert.equal(selectDayTable(state, late, at(15, 15)).rows[5]!.gust, "max 11");
  for (const key of ["2027-03-14", "2026-11-01"]) {
    const day = parseDayKey(key)!;
    const changed = { ...state, selection: { startDay: day, days: 2 } };
    assert.deepEqual(selectDayTable(changed, tableSet, at(15)).rows.map((r) => r.time), ["4a", "7a", "10a", "1p", "4p", "7p"], key);
  }
});

test("day table: tide high/low inside a window; max gust; rain total and chance only when it rains", () => {
  const { rows } = selectDayTable(state, tableSet, at(15, 15));
  assert.deepEqual(rows.map((r) => r.extreme), ["", "Low 7:00 AM · 0.4\u2009ft", "", "High 2:15 PM · 5.1\u2009ft", "", ""]);
  assert.deepEqual([rows[0]!.tide, rows[0]!.trendWord, rows[0]!.wind, rows[0]!.rotateDeg, rows[0]!.windFrom], ["2.0\u2009ft", "Rising", "7\u2009kt", 270, "from E"]);
  assert.deepEqual(rows.map((r) => r.gust), ["max 12", "max 20", "max 9", "max 9", "max 9", "max 9"]);
  assert.deepEqual(rows.map((r) => r.rain), ["", "0.05\u2009in · 63%", "", "", "", ""]);
  assert.equal(rows[0]!.sky, "Cloudy");
});

test("day table: current row only on today; missing data shows a dash", () => {
  const current = (now: Instant, s = state) => selectDayTable(s, tableSet, now).rows.map((r) => r.current);
  assert.deepEqual(current(at(15, 15)), [false, false, false, true, false, false]);
  assert.deepEqual(current(at(16)), [false, false, false, false, true, false]);
  assert.deepEqual(current(at(21)), Array(6).fill(false));
  assert.deepEqual(current(at(15), pickDate(state, parseDayKey("2027-01-01")!, at(15))), Array(6).fill(false));
  const empty = selectDayTable(state, { ...tableSet, forecasts: {} }, at(15, 15));
  assert.deepEqual(empty.rows[0], {
    time: "4a", tide: "—", trendWord: "", extreme: "", wind: "—", windFrom: "", gust: "max —", temp: "—", sky: "—", skyIcon: null, rain: "", current: false,
  });
  assert.deepEqual(empty.status, { state: "fresh", note: "No forecast for this date" });
});

test("day table: update line from the fetch time and cache period; loading omits times", () => {
  assert.equal(selectDayTable(state, tableSet, at(8)).updated, "Updated 7:42 AM · refreshes after 8:12 AM");
  const loading: ForecastSet = { forecasts: {}, status: { noaa: fresh, openMeteo: { state: "loading" } } };
  const vm = selectDayTable(state, loading, at(8));
  assert.equal(vm.updated, "");
  assert.equal(vm.status.state, "loading");
});

test("day table: each sky gets its own icon; clear is a sun, not a cloud", () => {
  const table = selectDayTable(state, set, at(15, 15));
  for (const row of table.rows) if (row.sky !== "—") assert.notEqual(row.skyIcon, null, row.time);
  assert.ok(table.rows.some((row) => row.skyIcon !== null));
});

test("selectors: cursor rows cache per id list, so several hover cards don't evict each other", () => {
  const a = ["tide"] as const, b = ["wind", "windGust"] as const;
  const first = selectCursor(state, set, a, at(15, 15));
  selectCursor(state, set, b, at(15, 15));
  assert.equal(selectCursor(state, set, a, at(15, 15)), first);
});
