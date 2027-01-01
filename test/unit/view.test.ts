// What the views put in their slots (docs/system-design.md §6; docs/design-system.md §4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as cursorInput from "../../src/app/view/cursor.ts";
import { Sources } from "../../src/app/model/enums.ts";
import * as dataTable from "../../src/app/view/data-table.ts";
import * as daySummary from "../../src/app/view/day-summary.ts";
import * as dateBar from "../../src/app/view/date-bar.ts";
import * as fixtures from "../../src/app/view/fixtures.ts";
import * as heroMetric from "../../src/app/view/hero-metric.ts";
import * as hoverCard from "../../src/app/view/hover-card.ts";
import * as dayTable from "../../src/app/view/day-table.ts";

test("view: hero metric shows Retry and source only on error, reason only when missing", () => {
  const error = heroMetric.slots(fixtures.heroMetric.error);
  assert.equal(error["retry"]!.hidden, false);
  assert.equal(error["source"]!.hidden, false);
  assert.equal(error["source"]!.text, "Open-Meteo");
  const stale = heroMetric.slots(fixtures.heroMetric.stale);
  assert.equal(stale["retry"]!.hidden, true);
  assert.deepEqual(stale["rotate"]!.attrs, { style: "--rot: 268deg" });
  assert.deepEqual(stale["icon"]!.attrs, { href: "#i-arrow" });
  assert.equal(heroMetric.slots(fixtures.heroMetric.missing)["reason"]!.text, "No forecast for this time");
  assert.equal(stale["reason"]!.hidden, true);
});

test("view: unknown hero metric ids throw", () => {
  assert.deepEqual(heroMetric.parseIds("tide, sky"), ["tide", "sky"]);
  assert.throws(() => heroMetric.parseIds("tide,waves"), /waves/);
});

test("view: date bar disables the ends and offers Now away from now", () => {
  const first = dateBar.slots(fixtures.dateBar.first);
  assert.equal(first["prev"]!.attrs!["disabled"], "");
  assert.equal(first["next"]!.attrs!["disabled"], null);
  assert.equal(first["now"]!.hidden, true);
  assert.equal(dateBar.slots(fixtures.dateBar.first, false)["now"]!.hidden, false);
  const last = dateBar.slots(fixtures.dateBar.last);
  assert.equal(last["next"]!.attrs!["disabled"], "");
  assert.equal(last["now"]!.hidden, false);
});

test("view: a table without rows keeps placeholder rows", () => {
  assert.ok(dataTable.slots(fixtures.dataTable.loading)["r3c2"]);
  const missing = dataTable.slots(fixtures.dataTable.missing);
  assert.equal(missing["r0c0"]!.text, "—");
  assert.equal(missing["r1c0"], undefined);
});

test("view: the page includes every component", () => {
  const read = (path: string) => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");
  const included = new Set<string>();
  const visit = (source: string) => {
    for (const [, path] of source.matchAll(/\{% include "([^"]+)" %\}/g)) {
      included.add(path!);
      visit(read(`_includes/${path}`));
    }
  };
  visit(read("index.liquid"));
  for (const file of readdirSync(new URL("../../src/_includes/components/", import.meta.url))) {
    assert.ok(included.has(`components/${file}`), file);
  }
});

test("view: the range input counts minutes from the start of the range", () => {
  const vm = fixtures.hoverCard.fresh;
  assert.equal(cursorInput.toInput(vm.t, vm.min), 480);
  assert.equal(cursorInput.fromInput(480, vm.min), vm.t);
  assert.deepEqual(cursorInput.slots(vm)["cursor"]!.attrs, { max: "1439", value: "480", "aria-valuetext": "8:00 AM" });
});

test("view: the hover card flips left of the cursor near the right edge", () => {
  assert.equal(hoverCard.placeCard(100, 192, 600), 112);
  assert.equal(hoverCard.placeCard(500, 192, 600), 296);
  // No room on either side: toward the roomier one, inside the chart.
  assert.equal(hoverCard.placeCard(100, 192, 270), 78);
  assert.equal(hoverCard.placeCard(200, 192, 270), 0);
});

test("view: day summary slots render every state without NaN/undefined", () => {
  for (const [state, vm] of Object.entries(fixtures.daySummary)) {
    const out = daySummary.slots(vm, Sources.openMeteo);
    const text = Object.values(out).flatMap((s) => [s.text, ...Object.values(s.attrs ?? {})]).join("|");
    assert.doesNotMatch(text, /NaN|undefined/, state);
    assert.deepEqual(vm.items.map((_, i) => out[`value${i}`]!.text), vm.items.map((item) => item.value), state);
    assert.equal(out["retry"]!.hidden, state !== "error", state);
  }
});

test("view: day table slots render every state without NaN/undefined", () => {
  for (const [state, vm] of Object.entries(fixtures.dayTable)) {
    const out = dayTable.slots(vm);
    assert.doesNotMatch(JSON.stringify(out), /NaN|undefined/, state);
    for (let i = 0; i < 6; i++) {
      for (const name of ["tide", "wind", "temp", "sky"]) assert.ok(out[`r${i}${name}`]!.text, `${state}: r${i}${name}`);
    }
  }
  const full = dayTable.slots(fixtures.dayTable.fresh);
  assert.deepEqual(full["r0"], { attrs: { "aria-current": "true" } });
  assert.deepEqual(full["r0dir"], { hidden: false, attrs: { style: "--rot: 268deg" } });
  const blank = dayTable.slots(fixtures.dayTable.missing);
  assert.deepEqual([blank["r0rain"]!.hidden, blank["r0extreme"]!.hidden, blank["r0icon"]!.hidden, blank["r0trend"]!.hidden], [true, true, true, true]);
});
