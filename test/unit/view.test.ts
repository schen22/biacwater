// What the views put in their slots (docs/system-design.md §6; docs/design-system.md §4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as dataTable from "../../src/app/view/data-table.ts";
import * as dateBar from "../../src/app/view/date-bar.ts";
import * as fixtures from "../../src/app/view/fixtures.ts";
import * as heroMetric from "../../src/app/view/hero-metric.ts";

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
