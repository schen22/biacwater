// Open-Meteo provider (docs/system-design.md §4.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fields, openMeteoProvider, openMeteoUrl, parseOpenMeteo } from "../../src/app/service/providers/open-meteo.ts";
import { dayRange, fromUnixSeconds, parseDayKey } from "../../src/app/model/time.ts";
import type { DayKey, Forecast } from "../../src/app/model/types.ts";

const fixtureText = readFileSync(new URL("../fixtures/open-meteo-2026-12-31.json", import.meta.url), "utf8");
type Group = Record<string, unknown[]>;
const fixture = () => JSON.parse(fixtureText) as { minutely_15: Group; hourly: Group; daily: Group };
const ofType = (list: readonly Forecast[], type: string) => list.filter((f) => f.type === type);

test("open-meteo: fixture parses to 1,536 × 3 wind forecasts, 384 × 6 hourly, 32 daylight; unknown weather code → unknown", () => {
  const out = parseOpenMeteo(fixture());
  for (const t of ["wind", "windGust", "windDirection"]) assert.equal(ofType(out, t).length, 1536, t);
  for (const t of ["temperature", "apparentTemperature", "humidity", "precipitationChance", "precipitationAmount", "sky"]) assert.equal(ofType(out, t).length, 384, t);
  assert.equal(ofType(out, "daylight").length, 32);
  assert.equal(out.length, 1536 * 3 + 384 * 6 + 32);
  assert.ok(out.every((f, i) => i === 0 || out[i - 1]!.time <= f.time), "sorted by time");

  const raw = fixture();
  assert.deepEqual(ofType(out, "wind")[0], {
    type: "wind", time: fromUnixSeconds(1798704000), value: raw.minutely_15.wind_speed_10m![0], unit: "knots", source: "openMeteo",
  });
  assert.deepEqual(ofType(out, "daylight").slice(0, 2).map((f) => f.value), ["day", "night"]);
  assert.equal(ofType(out, "daylight")[0]!.time, fromUnixSeconds(1798730596));

  raw.hourly.weather_code!.splice(0, 16, 0, 2, 3, 48, 51, 67, 77, 86, 82, 99, 85, 1, 4, 58, 100, null);
  raw.minutely_15.wind_speed_10m![0] = null;
  const edited = parseOpenMeteo(raw);
  assert.deepEqual(ofType(edited, "sky").slice(0, 16).map((f) => f.value), [
    "clear", "partlyCloudy", "cloudy", "fog", "drizzle", "rain", "snow", "snow", "showers", "thunder", "snow", "partlyCloudy",
    "unknown", "unknown", "unknown", null,
  ]);
  assert.equal(ofType(edited, "wind")[0]!.value, null);
});

test("open-meteo: fixture has hourly humidity in %", () => {
  const raw = JSON.parse(fixtureText) as { hourly_units: Record<string, string>; hourly: Group };
  assert.equal(raw.hourly_units["relative_humidity_2m"], "%");
  const humidity = ofType(parseOpenMeteo(raw), "humidity");
  assert.equal(humidity.length, 384);
  assert.deepEqual(humidity[0], {
    type: "humidity", time: fromUnixSeconds(1798704000), value: raw.hourly["relative_humidity_2m"]![0], unit: "percent", source: "openMeteo",
  });
});

test("open-meteo: malformed input throws parse errors", () => {
  const broken = (edit: (raw: ReturnType<typeof fixture>) => void) => {
    const raw = fixture();
    edit(raw);
    return () => parseOpenMeteo(raw);
  };
  const cases = [
    () => parseOpenMeteo(null),
    () => parseOpenMeteo({ error: true }),
    broken((r) => { delete (r as Partial<typeof r>).hourly; }), // missing group
    broken((r) => { delete r.hourly.temperature_2m; }), // missing field
    broken((r) => { r.minutely_15.wind_speed_10m!.pop(); }), // length mismatch
    broken((r) => { r.daily.sunset!.pop(); }),
    broken((r) => { r.hourly.precipitation![3] = "0.1"; }), // non-number
    broken((r) => { r.hourly.time![3] = null; }),
    broken((r) => { r.daily.sunrise![0] = "07:23"; }),
  ];
  for (const parse of cases) assert.throws(parse, /^Error: parse: /);
});

test("open-meteo: request URL lists exactly the field map's fields", () => {
  const params = new URL(openMeteoUrl).searchParams;
  for (const group of ["minutely_15", "hourly", "daily"]) {
    const wanted = Object.values(fields).filter((f) => f.group === group).flatMap((f) => f.fields);
    assert.deepEqual(params.get(group)?.split(","), wanted, group);
  }
  assert.equal(openMeteoUrl,
    "https://api.open-meteo.com/v1/forecast?latitude=37.5068&longitude=-122.2119&forecast_days=16" +
    "&minutely_15=wind_speed_10m,wind_gusts_10m,wind_direction_10m" +
    "&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,weather_code&daily=sunrise,sunset" +
    "&timeformat=unixtime&timezone=America/Los_Angeles&wind_speed_unit=kn&temperature_unit=fahrenheit&precipitation_unit=inch");
});

test("open-meteo: load passes the signal to fetch, parses, and reports http errors", async (t) => {
  let status = 200;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(fixtureText, { status }));
  const { signal } = new AbortController();
  const timeRange = dayRange(parseDayKey("2026-12-31") as DayKey, 1);
  assert.equal((await openMeteoProvider.load(timeRange, signal)).length, 6944);
  assert.deepEqual(fetchMock.mock.calls[0]!.arguments, [openMeteoUrl, { signal }]);
  status = 429;
  await assert.rejects(openMeteoProvider.load(timeRange, signal), /^Error: http: 429$/);
});

test("open-meteo: a unit other than the one requested throws", () => {
  const raw = JSON.parse(readFileSync(new URL("../fixtures/open-meteo-2026-12-31.json", import.meta.url), "utf8"));
  raw.minutely_15_units.wind_speed_10m = "km/h";
  assert.throws(() => parseOpenMeteo(raw), /parse: minutely_15.wind_speed_10m is in km\/h/);
});
