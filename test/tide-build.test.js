// The day files an offline build writes (docs/system-design.md §3.5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toDayFiles } from "../src/app/service/providers/noaa-tide.ts";
import { formatTime } from "../src/app/model/time.ts";

const QUARTER = 15 * 60_000;

test("tide file: holds Forecast objects (schema v1); ends at the next day's 00:00", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "tide-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  execSync(`npx @11ty/eleventy --output=${tmp}/ --quiet`, { stdio: "ignore", env: { ...process.env, TIDES_SOURCE: "fixtures" } });
  const dir = join(tmp, "data", "tide");
  const read = (day) => JSON.parse(readFileSync(join(dir, `${day}.json`), "utf8"));

  assert.deepEqual(readdirSync(dir).sort(), ["2026-12-31", "2027-01-01", "2027-03-14", "2027-11-07"].map((d) => `${d}.json`));
  for (const [day, readings, start, end] of [
    ["2026-12-31", 97, Date.UTC(2026, 11, 31, 8), Date.UTC(2027, 0, 1, 8)],
    ["2027-03-14", 93, Date.UTC(2027, 2, 14, 8), Date.UTC(2027, 2, 15, 7)],
    ["2027-11-07", 101, Date.UTC(2027, 10, 7, 7), Date.UTC(2027, 10, 8, 8)],
  ]) {
    const file = read(day);
    assert.deepEqual([file.v, file.day], [1, day]);
    const tide = file.forecasts.filter((f) => f.type === "tide");
    assert.equal(tide.length, readings, day);
    assert.deepEqual([tide[0].time, tide.at(-1).time], [start, end], day);
    assert.ok(file.forecasts.every((f, i) => i === 0 || f.time >= file.forecasts[i - 1].time), `${day}: sorted`);
    for (const f of file.forecasts) assert.deepEqual(Object.keys(f), ["type", "time", "value", "unit", "source"]);
  }
  const events = read("2026-12-31").forecasts.filter((f) => f.type !== "tide");
  assert.deepEqual(
    events.map((f) => [f.type, formatTime(f.time, "clock"), f.value]),
    [["highTide", "6:28 AM", 8.063], ["lowTide", "1:13 PM", 1.309], ["highTide", "7:04 PM", 5.835]],
  );
});

test("tide file: a missing reading inside the data fails instead of writing a short day", () => {
  const start = Date.UTC(2026, 11, 31, 8);
  const readings = Array.from({ length: 97 }, (_, i) => ({ type: "tide", time: start + i * QUARTER, value: 1, unit: "feet", source: "noaa" }));
  assert.equal(toDayFiles(readings).length, 1);
  assert.throws(() => toDayFiles(readings.toSpliced(40, 1)), /2026-12-31: 96 readings, expected 97/);
});
