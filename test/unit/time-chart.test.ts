// TimeChart's pure parts (docs/design-system.md §6).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fixtures from "../../src/app/view/fixtures.ts";
import { chartData, placeMarks, slots } from "../../src/app/view/time-chart.ts";

test("time chart: x in seconds, gaps stay null, another series' times are left undefined", () => {
  const vm = fixtures.timeChart.fresh;
  const [x, wind, gust] = chartData(vm);
  assert.deepEqual(x, [0, 3600, 5400, 7200]);
  assert.deepEqual(wind, [8, null, undefined, 12]);
  assert.deepEqual(gust, [14, undefined, 15, 18]);
});

test("time chart: a colliding later mark label goes below its point", () => {
  const bounds = { left: 0, top: 0, width: 300, height: 200 };
  const [a, b, c] = placeMarks([{ x: 100, y: 50, width: 80 }, { x: 140, y: 52, width: 80 }, { x: 295, y: 150, width: 80 }], 12, 6, bounds);
  assert.deepEqual(a, { left: 60, top: 32 });
  assert.deepEqual(b, { left: 100, top: 58 });
  // Kept inside the right edge; no collision, so above.
  assert.deepEqual(c, { left: 220, top: 132 });
});

test("time chart: a mark at the top edge is labelled below", () => {
  const [a] = placeMarks([{ x: 100, y: 5, width: 40 }], 12, 6, { left: 0, top: 0, width: 300, height: 200 });
  assert.equal(a!.top, 11);
});

test("time chart: title from the view model, Retry and source only on error", () => {
  assert.equal(slots(fixtures.timeChart.fresh)["title"]!.text, "Wind & gusts · kt");
  assert.equal(slots(fixtures.timeChart.fresh)["retry"]!.hidden, true);
  assert.equal(slots(fixtures.timeChart.error)["retry"]!.hidden, false);
  assert.equal(slots(fixtures.timeChart.error)["source"]!.text, "Open-Meteo");
});
