// Lookups over forecast lists (docs/system-design.md §3.4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryAt, forecastsIn, nextOf, trendAt, valueAt } from "../../src/app/model/lookup.ts";
import type { CategoryTypeId, NumberTypeId } from "../../src/app/model/forecast-types.ts";
import type { CategoryValue } from "../../src/app/model/enums.ts";
import { asInstant, MINUTE } from "../../src/app/model/time.ts";
import type { Forecast, ForecastSet } from "../../src/app/model/types.ts";

const at = (min: number) => asInstant(min * MINUTE);
const num = (type: NumberTypeId, ...rows: [number, number | null][]): Forecast[] =>
  rows.map(([m, value]) => ({ type, time: at(m), value, unit: "feet", source: "noaa" }));
const cat = (type: CategoryTypeId, ...rows: [number, CategoryValue | null][]): Forecast[] =>
  rows.map(([m, value]) => ({ type, time: at(m), value, source: "openMeteo" }));
const setOf = (forecasts: ForecastSet["forecasts"]): ForecastSet =>
  ({ forecasts, status: { noaa: { state: "loading" }, openMeteo: { state: "loading" } } });

test("lookup: line, shortestTurn (350→10 passes 0), hourEnding, hold, none; null neighbour → null", () => {
  const set = setOf({
    tide: num("tide", [0, 2], [60, 4], [120, null], [180, 6]),
    windDirection: num("windDirection", [0, 350], [60, 10], [120, 350], [180, 360]),
    precipitationAmount: num("precipitationAmount", [60, 0.1], [120, null], [180, 0.3]),
    sky: cat("sky", [60, "fog"], [120, "rain"]),
    daylight: cat("daylight", [60, "day"], [120, "night"]),
    highTide: num("highTide", [60, 5.8]),
  });
  // line
  assert.equal(valueAt(set, "tide", at(15)), 2.5);
  assert.equal(valueAt(set, "tide", at(60)), 4); // exact, although the next one is null
  assert.equal(valueAt(set, "tide", at(90)), null);
  assert.equal(valueAt(set, "tide", at(150)), null);
  assert.equal(valueAt(set, "tide", at(-1)), null);
  assert.equal(valueAt(set, "tide", at(181)), null);
  assert.equal(valueAt(set, "wind", at(0)), null); // no list at all
  // shortestTurn: both directions round the compass, always in [0, 360)
  assert.equal(valueAt(set, "windDirection", at(15)), 355);
  assert.equal(valueAt(set, "windDirection", at(30)), 0);
  assert.equal(valueAt(set, "windDirection", at(45)), 5);
  assert.equal(valueAt(set, "windDirection", at(90)), 0);
  assert.equal(valueAt(set, "windDirection", at(180)), 0); // a reading of 360
  // hourEnding
  assert.equal(valueAt(set, "precipitationAmount", at(0)), 0.1);
  assert.equal(valueAt(set, "precipitationAmount", at(60)), 0.1);
  assert.equal(valueAt(set, "precipitationAmount", at(61)), null);
  assert.equal(valueAt(set, "precipitationAmount", at(121)), 0.3);
  assert.equal(valueAt(set, "precipitationAmount", at(181)), null);
  assert.equal(categoryAt(set, "sky", at(61)), "rain");
  assert.equal(categoryAt(set, "sky", at(121)), null);
  // hold
  assert.equal(categoryAt(set, "daylight", at(60)), "day");
  assert.equal(categoryAt(set, "daylight", at(119)), "day");
  assert.equal(categoryAt(set, "daylight", at(500)), "night");
  // none
  assert.equal(valueAt(set, "highTide", at(60)), 5.8);
  assert.equal(valueAt(set, "highTide", at(59)), null);
  assert.equal(valueAt(set, "highTide", at(61)), null);
});

test("lookup: daylight before the first sunrise is night", () => {
  assert.equal(categoryAt(setOf({ daylight: cat("daylight", [60, "day"]) }), "daylight", at(0)), "night");
  assert.equal(categoryAt(setOf({ daylight: cat("daylight", [60, "night"]) }), "daylight", at(0)), "day");
  assert.equal(categoryAt(setOf({ daylight: [] }), "daylight", at(0)), null);
  assert.equal(categoryAt(setOf({ sky: cat("sky") }), "sky", at(0)), null);
});

test("lookup: trendAt rising/falling/steady; nextOf finds the next high/low after t", () => {
  const set = setOf({
    tide: num("tide", [0, 1], [60, 7], [120, 1], [180, 1.2]),
    windDirection: num("windDirection", [0, 350], [60, 10]),
    highTide: num("highTide", [60, 7], [300, 6]),
    lowTide: num("lowTide", [200, 0.5]),
  });
  assert.equal(trendAt(set, "tide", at(0)), "rising");
  assert.equal(trendAt(set, "tide", at(60)), "falling");
  assert.equal(trendAt(set, "tide", at(130)), "steady"); // +0.033 ft in 10 min
  assert.equal(trendAt(set, "tide", at(175)), null); // t + 10 min is past the data
  assert.equal(trendAt(set, "windDirection", at(25)), "rising"); // 358 → 1 turns clockwise

  const tides = ["highTide", "lowTide"] as const;
  assert.equal(nextOf(set, tides, at(0))?.time, at(60));
  assert.equal(nextOf(set, tides, at(60))?.type, "lowTide"); // strictly after
  assert.equal(nextOf(set, tides, at(200))?.time, at(300));
  assert.equal(nextOf(set, tides, at(300)), null);

  assert.deepEqual(forecastsIn(set, "tide", { start: at(60), end: at(180) }).map((f) => f.time), [at(60), at(120)]);
  assert.deepEqual(forecastsIn(set, "wind", { start: at(0), end: at(180) }), []);
});
