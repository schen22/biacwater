// NOAA parser and build-time provider (docs/system-design.md §4.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NoaaTideProvider, parseNoaa } from "../../src/app/service/providers/noaa-tide.ts";
import { asInstant, dayKeyOf, formatTime } from "../../src/app/model/time.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));

test("noaa: fixture parses to 15-min tide and NOAA's high/low times for the day", () => {
  const curve = parseNoaa(fixture("noaa-15min-2026-12-31.json"), "curve");
  assert.equal(curve.length, 193);
  assert.deepEqual(curve[0], { type: "tide", time: Date.UTC(2026, 11, 31, 8), value: 1.51, unit: "feet", source: "noaa" });
  assert.ok(curve.every((f, i) => i === 0 || f.time - (curve[i - 1]?.time ?? 0) === 15 * 60_000));
  const events = parseNoaa(fixture("noaa-hilo-2026-12-31.json"), "hilo")
    .filter((f) => dayKeyOf(f.time) === "2026-12-31")
    .map((f) => [f.type, formatTime(f.time, "clock"), f.value]);
  assert.deepEqual(events, [["highTide", "6:28 AM", 8.063], ["lowTide", "1:13 PM", 1.309], ["highTide", "7:04 PM", 5.835]]);
});

test("noaa: malformed input throws parse errors", () => {
  const one = (p: object) => ({ predictions: [p] });
  const t = "2026-12-31 08:00";
  const bad: [unknown, "curve" | "hilo"][] = [
    [null, "curve"],
    [{}, "curve"],
    [{ error: { message: "No data was found" } }, "curve"],
    [{ predictions: [null] }, "curve"],
    [one({ v: "1" }), "curve"],
    [one({ t: "2026-12-31T08:00", v: "1" }), "curve"],
    [one({ t, v: "high" }), "curve"],
    [one({ t, v: "" }), "curve"],
    [one({ t, v: "Infinity" }), "curve"],
    [one({ t, v: 1 }), "curve"],
    [one({ t, v: "1" }), "hilo"],
    [one({ t, v: "1", type: "HH" }), "hilo"],
  ];
  for (const [raw, kind] of bad) assert.throws(() => parseNoaa(raw, kind), /^Error: parse: /, JSON.stringify(raw));
});

const DAY = 86_400_000;
const range = (days: number) => ({ start: asInstant(Date.UTC(2027, 0, 1, 8)), end: asInstant(Date.UTC(2027, 0, 1, 8) + days * DAY) });
const signal = new AbortController().signal;
const ok = () => new Response(JSON.stringify({ predictions: [{ t: "2027-01-01 08:00", v: "1.23456", type: "H" }] }));

test("noaa: provider asks for both products in chunks of at most 31 days", async () => {
  const urls: string[] = [];
  const provider = new NoaaTideProvider({ fetch: async (u) => { urls.push(String(u)); return ok(); } });
  await provider.load(range(40), signal);
  assert.deepEqual(urls.map((u) => /&interval=(\w+)&begin_date=(.*)$/.exec(u)?.slice(1)), [
    ["15", "20270101%2008:00&end_date=20270201%2007:59"],
    ["hilo", "20270101%2008:00&end_date=20270201%2007:59"],
    ["15", "20270201%2008:00&end_date=20270210%2007:59"],
    ["hilo", "20270201%2008:00&end_date=20270210%2007:59"],
  ]);
});

test("noaa: provider retries a network error, a 504 page and non-JSON, waiting 5 s then 15 s", async () => {
  for (const fail of [
    () => { throw new TypeError("fetch failed"); },
    () => new Response("<html>504</html>", { status: 504 }),
    () => new Response("<html>oops</html>"),
  ]) {
    let calls = 0;
    const waits: number[] = [];
    const provider = new NoaaTideProvider({
      fetch: async () => (++calls <= 2 ? fail() : ok()),
      sleep: async (ms) => { waits.push(ms); },
    });
    const out = await provider.load(range(1), signal);
    assert.deepEqual(waits, [5000, 15000]);
    assert.deepEqual(out.map((f) => [f.type, f.value]), [["tide", 1.235], ["highTide", 1.235]]);
  }
});

test("noaa: provider throws after 3 failed tries, and at once on an error answer or an empty chunk", async () => {
  const attempts = async (respond: () => Response): Promise<number> => {
    let calls = 0;
    const provider = new NoaaTideProvider({ fetch: async () => { calls++; return respond(); }, sleep: async () => {} });
    await assert.rejects(provider.load(range(2), signal), /NOAA|parse: /);
    return calls;
  };
  assert.equal(await attempts(() => new Response("down", { status: 503 })), 3);
  assert.equal(await attempts(() => new Response('{"error":{"message":"bad station"}}')), 1);
  assert.equal(await attempts(() => new Response("nope", { status: 404 })), 1);
  assert.equal(await attempts(() => new Response('{"predictions":[]}')), 1);
});
