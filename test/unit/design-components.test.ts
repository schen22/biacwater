// Design-system checks 1, 2, 6 and 8 (docs/design-system.md § Checks). Check 1 is the compiler's:
// fixtures.ts types every component's states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as dataTable from "../../src/app/view/data-table.ts";
import * as dateBar from "../../src/app/view/date-bar.ts";
import * as daySummary from "../../src/app/view/day-summary.ts";
import * as dayTable from "../../src/app/view/day-table.ts";
import type { Slots } from "../../src/app/view/dom.ts";
import * as fixtures from "../../src/app/view/fixtures.ts";
import * as heroMetric from "../../src/app/view/hero-metric.ts";
import * as hoverCard from "../../src/app/view/hover-card.ts";
import * as sourceList from "../../src/app/view/source-list.ts";
import * as statusNote from "../../src/app/view/status-note.ts";
import * as timeChart from "../../src/app/view/time-chart.ts";

const root = new URL("../../", import.meta.url);
const files = (dir: string) => readdirSync(new URL(dir, root));

test("design: view files import only view models, sibling views and model ids", () => {
  const allowed = /^(\.\/[\w-]+|\.\.\/viewmodel\/(types|copy)|\.\.\/model\/(presentation|enums))\.ts$/;
  const bad: string[] = [];
  for (const f of files("src/app/view/")) {
    const source = readFileSync(new URL(`src/app/view/${f}`, root), "utf8");
    for (const [, path] of source.matchAll(/(?:\bfrom|\bimport\s*\(?)\s*["']([^"']+)["']/g)) {
      // uPlot draws the charts, so only TimeChart may import it.
      if (f === "time-chart.ts" && path === "uplot") continue;
      if (!allowed.test(path!)) bad.push(`${f}: ${path}`);
    }
  }
  assert.deepEqual(bad, []);
});

const each = <T>(set: Record<string, T>, slots: (vm: T) => Slots) =>
  Object.entries(set).map(([state, vm]) => ({ state, vm, out: slots(vm) }));
const strings = (out: Slots): string[] =>
  Object.values(out).flatMap((s) => [s.text, ...Object.values(s.attrs ?? {})]).filter((v) => typeof v === "string");

test("design: every fixture shows its status note, — when missing, and no NaN", () => {
  const rendered = [
    ...each(fixtures.statusNote, (vm) => statusNote.slots(vm)).map((r) => ({ ...r, notes: [r.vm.note], dash: false })),
    ...each(fixtures.heroMetric, heroMetric.slots).map((r) => ({ ...r, notes: [r.vm.status.note], dash: r.state === "missing" })),
    ...each(fixtures.dataTable, (vm) => dataTable.slots(vm)).map((r) => ({ ...r, notes: [r.vm.status.note], dash: r.state === "missing" })),
    ...each(fixtures.daySummary, (vm) => daySummary.slots(vm)).map((r) => ({ ...r, notes: [r.vm.status.note], dash: r.state === "missing" })),
    ...each(fixtures.dayTable, (vm) => dayTable.slots(vm)).map((r) => ({ ...r, notes: [r.vm.status.note], dash: r.state === "missing" })),
    ...each(fixtures.sourceList, sourceList.slots).map((r) => ({ ...r, notes: r.vm.map((s) => s.status.note), dash: false })),
    ...each(fixtures.timeChart, timeChart.slots).map((r) => ({ ...r, notes: [r.vm.status.note], dash: false })),
    ...each(fixtures.hoverCard, hoverCard.slots).map((r) => ({ ...r, notes: [], dash: false })),
    ...each(fixtures.dateBar, (vm) => dateBar.slots(vm)).map((r) => ({ ...r, notes: [], dash: false })),
  ];
  for (const { state, out, notes, dash } of rendered) {
    const all = strings(out);
    for (const note of notes) if (note) assert.ok(all.includes(note), `${state}: note "${note}"`);
    if (dash) assert.ok(all.includes("—"), `${state}: no dash`);
    assert.doesNotMatch(all.join("|"), /NaN|undefined|null/, state);
  }
});

/** Components still waiting for their §12 row in docs/design-system.md. */
const PENDING_DOCS: string[] = [];

test("design: the §12 table lists exactly the component files", () => {
  const doc = readFileSync(new URL("docs/design-system.md", root), "utf8");
  const table = doc.split("## 12. Components")[1]!.split("\n## ")[0]!;
  const rows = [...table.matchAll(/^\| (\w+) \| `/gm)]
    .map((m) => m[1]!.replace(/(?<=[a-z])(?=[A-Z])/g, "-").toLowerCase())
    .sort();
  const components = files("src/_includes/components/").map((f) => f.replace(".liquid", "")).sort();
  assert.ok(rows.length >= 5, "table parsed");
  assert.deepEqual(components, [...rows, ...PENDING_DOCS].sort());
  const views = files("src/app/view/").map((f) => f.replace(".ts", ""));
  for (const name of [...rows, ...PENDING_DOCS]) assert.ok(views.includes(name), `view/${name}.ts`);
});

test("design: the day summary markup has a slot for every label", async () => {
  const { readFileSync } = await import("node:fs");
  const { dayLabels } = await import("../../src/app/viewmodel/copy.ts");
  const liquid = readFileSync(new URL("../../src/_includes/components/day-summary.liquid", import.meta.url), "utf8");
  const last = Number(/\(0\.\.(\d+)\)/.exec(liquid)?.[1]);
  assert.equal(last + 1, Object.keys(dayLabels).length);
});
