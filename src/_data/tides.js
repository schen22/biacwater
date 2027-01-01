// Build-time tide data: one TideDayFile per Pacific day (docs/system-design.md §3.5).
// TIDES_SOURCE=fixtures builds offline from test/fixtures; anything else asks NOAA.
import { readdirSync, readFileSync } from "node:fs";
import { NoaaTideProvider, parseNoaa, toDayFiles } from "../app/service/providers/noaa-tide.ts";
import { asInstant, dayKeyOf, dayRange, MINUTE } from "../app/model/time.ts";

const MONTHS = 13;
const MIN_DAYS = 76; // today + 15, plus 60

function fromFixtures() {
  const dir = new URL("../../test/fixtures/", import.meta.url);
  const read = (prefix, kind) =>
    readdirSync(dir)
      .filter((name) => name.startsWith(prefix))
      .map((name) => parseNoaa(JSON.parse(readFileSync(new URL(name, dir), "utf8")), kind));
  const events = read("noaa-hilo-", "hilo").flat();
  // Each curve fixture is its own unbroken stretch; the stretches are months apart.
  return read("noaa-15min-", "curve").flatMap((curve) => toDayFiles([...curve, ...events]));
}

async function fromNoaa() {
  const today = dayKeyOf(asInstant(Date.now()));
  const [y, m, d] = today.split("-").map(Number);
  const days = (Date.UTC(y, m - 1 + MONTHS, d) - Date.UTC(y, m - 1, d)) / 86_400_000;
  const { start, end } = dayRange(today, days);
  // One minute past the end brings in the last day's closing 00:00 reading.
  const timeRange = { start, end: asInstant(end + MINUTE) };
  const files = toDayFiles(await new NoaaTideProvider().load(timeRange, new AbortController().signal));
  if (files.length < MIN_DAYS) throw new Error(`tides: only ${files.length} days from NOAA, need ${MIN_DAYS}`);
  const bare = files.find((file) => file.forecasts.every((f) => f.type === "tide"));
  if (bare) throw new Error(`tides: no high or low for ${bare.day}`);
  return files;
}

export default () => (process.env.TIDES_SOURCE === "fixtures" ? fromFixtures() : fromNoaa());
