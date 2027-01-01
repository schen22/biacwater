// TimeChart's pure parts (docs/design-system.md §6).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fixtures from "../../src/app/view/fixtures.ts";
import { chartData, slots } from "../../src/app/view/time-chart.ts";

test("time chart: x in seconds, gaps stay null, another series' times are left undefined", () => {
  const vm = fixtures.timeChart.fresh;
  const [x, wind, gust] = chartData(vm);
  assert.deepEqual(x, [0, 3600, 5400, 7200]);
  assert.deepEqual(wind, [8, null, undefined, 12]);
  assert.deepEqual(gust, [14, undefined, 15, 18]);
});

test("time chart: title from the view model, Retry and source only on error", () => {
  assert.equal(slots(fixtures.timeChart.fresh)["title"]!.text, "Wind & gusts · kt");
  assert.equal(slots(fixtures.timeChart.fresh)["retry"]!.hidden, true);
  assert.equal(slots(fixtures.timeChart.error)["retry"]!.hidden, false);
  assert.equal(slots(fixtures.timeChart.error)["source"]!.text, "Open-Meteo");
});
