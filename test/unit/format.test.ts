// Numbers, units and missing values (docs/design-system.md §2 and §4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { asInstant } from "../../src/app/model/time.ts";
import type { ForecastSet } from "../../src/app/model/types.ts";
import { init } from "../../src/app/viewmodel/actions.ts";
import { formatNumber, spoken, withUnit } from "../../src/app/viewmodel/format.ts";
import { selectHeroMetrics } from "../../src/app/viewmodel/selectors.ts";

test("format: real minus, no −0.0, thin space, none before ° and %", () => {
  assert.equal(formatNumber("tide", -0.4), "\u22120.4");
  assert.equal(formatNumber("tide", -0.04), "0.0");
  assert.equal(formatNumber("temperature", -0.4), "0");
  assert.equal(withUnit("tide", -0.4), "\u22120.4\u2009ft");
  assert.equal(withUnit("wind", 5), "5\u2009kt");
  assert.equal(withUnit("precipitationAmount", 0.6), "0.60\u2009in");
  assert.equal(withUnit("temperature", 55), "55°F");
  assert.equal(withUnit("precipitationChance", 40), "40%");
  assert.equal(spoken("tide", "\u22121"), "\u22121 foot");
});

test("format: null is a bare dash with a reason, but only once data has arrived", () => {
  assert.equal(withUnit("tide", null), "—");
  const now = asInstant(Date.UTC(2026, 11, 31, 20));
  const fetchedAt = now;
  const arrived: ForecastSet = { forecasts: {}, status: { noaa: { state: "fresh", fetchedAt }, openMeteo: { state: "stale", fetchedAt } } };
  for (const { text } of selectHeroMetrics(init(now), arrived, now)) {
    assert.deepEqual([text.value, text.unit, text.reason], ["—", "", "No forecast for this time"], text.label);
  }
  // DS §4: while loading or on error the status note speaks; no per-value reason.
  const waiting: ForecastSet = { forecasts: {}, status: { noaa: { state: "loading" }, openMeteo: { state: "error", error: "timeout" } } };
  for (const { text } of selectHeroMetrics(init(now), waiting, now)) {
    assert.deepEqual([text.value, text.reason], ["—", undefined], text.label);
  }
});
