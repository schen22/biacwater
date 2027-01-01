// Open-Meteo provider: builds the request and parses the answer (docs/system-design.md §4.1).
import { Daylight, Sky } from "../../model/enums.ts";
import { ForecastTypes, isNumberType } from "../../model/forecast-types.ts";
import type { TypesFrom } from "../../model/forecast-types.ts";
import { fromUnixSeconds } from "../../model/time.ts";
import type { Forecast, Provider } from "../../model/types.ts";
import type { UnitId } from "../../model/enums.ts";

type GroupId = "minutely_15" | "hourly" | "daily";

export const fields = {
  wind:                { group: "minutely_15", fields: ["wind_speed_10m"] },
  windGust:            { group: "minutely_15", fields: ["wind_gusts_10m"] },
  windDirection:       { group: "minutely_15", fields: ["wind_direction_10m"] },
  temperature:         { group: "hourly",      fields: ["temperature_2m"] },
  apparentTemperature: { group: "hourly",      fields: ["apparent_temperature"] },
  humidity:            { group: "hourly",      fields: ["relative_humidity_2m"] },
  precipitationChance: { group: "hourly",      fields: ["precipitation_probability"] },
  precipitationAmount: { group: "hourly",      fields: ["precipitation"] },
  sky:                 { group: "hourly",      fields: ["weather_code"] },
  daylight:            { group: "daily",       fields: ["sunrise", "sunset"] },
} as const satisfies Record<TypesFrom<"openMeteo">, { group: GroupId; fields: readonly string[] }>;

const fieldsIn = (group: GroupId): string =>
  Object.values(fields).filter((f) => f.group === group).flatMap((f) => f.fields).join(",");

export const openMeteoUrl =
  "https://api.open-meteo.com/v1/forecast?latitude=37.5068&longitude=-122.2119&forecast_days=16" +
  `&minutely_15=${fieldsIn("minutely_15")}&hourly=${fieldsIn("hourly")}&daily=${fieldsIn("daily")}` +
  "&timeformat=unixtime&timezone=America/Los_Angeles" +
  "&wind_speed_unit=kn&temperature_unit=fahrenheit&precipitation_unit=inch";

/** WMO weather code → Sky; any code not listed is `unknown`. */
const skyByCode = new Map<number, Sky>(
  (
    [
      [Sky.clear, [0]],
      [Sky.partlyCloudy, [1, 2]],
      [Sky.cloudy, [3]],
      [Sky.fog, [45, 48]],
      [Sky.drizzle, [51, 52, 53, 54, 55, 56, 57]],
      [Sky.rain, [61, 62, 63, 64, 65, 66, 67]],
      [Sky.snow, [71, 72, 73, 74, 75, 76, 77, 85, 86]],
      [Sky.showers, [80, 81, 82]],
      [Sky.thunder, [95, 96, 99]],
    ] as const
  ).flatMap(([sky, codes]) => codes.map((code): [number, Sky] => [code, sky])),
);

function objectAt(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new Error(`parse: ${name} is not an object`);
  return value as Record<string, unknown>;
}

function arrayAt(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`parse: ${name} is not an array`);
  return value;
}

const isNumber = (v: unknown): v is number => Number.isFinite(v);

/** How Open-Meteo spells each unit in its `*_units` block; a mismatch means the request was ignored. */
const apiUnit = { knots: "kn", degrees: "°", fahrenheit: "°F", percent: "%", inches: "inch" } as const satisfies Partial<Record<UnitId, string>>;

function checkUnit(root: Record<string, unknown>, group: GroupId, field: string, expected: string): void {
  const got = objectAt(root[`${group}_units`], `${group}_units`)[field];
  if (got !== expected) throw new Error(`parse: ${group}.${field} is in ${String(got)}, expected ${expected}`);
}

/** One group of the answer: its times, and its value arrays checked against them. */
function readGroup(root: Record<string, unknown>, group: GroupId) {
  const object = objectAt(root[group], group);
  const time = arrayAt(object.time, `${group}.time`);
  if (!time.every(isNumber)) throw new Error(`parse: ${group}.time has a non-number`);
  const values = (field: string): readonly (number | null)[] => {
    const list = arrayAt(object[field], `${group}.${field}`);
    if (list.length !== time.length) throw new Error(`parse: ${group}.${field} length differs from time`);
    if (!list.every((v): v is number | null => v === null || isNumber(v))) {
      throw new Error(`parse: ${group}.${field} has a non-number`);
    }
    return list;
  };
  return { time, values };
}

export function parseOpenMeteo(raw: unknown): Forecast[] {
  const root = objectAt(raw, "response");
  const groups = { minutely_15: readGroup(root, "minutely_15"), hourly: readGroup(root, "hourly"), daily: readGroup(root, "daily") };
  const out: Forecast[] = [];
  const source = "openMeteo";

  for (const type of Object.keys(fields) as (keyof typeof fields)[]) {
    const { group, fields: names } = fields[type];
    const { time, values } = groups[group];
    if (type === "daylight") {
      // The values are themselves times: each sunrise starts the day, each sunset the night.
      for (const name of names) {
        checkUnit(root, group, name, "unixtime");
        const value = name === "sunrise" ? Daylight.day : Daylight.night;
        for (const seconds of values(name)) {
          if (seconds !== null) out.push({ type, time: fromUnixSeconds(seconds), value, source });
        }
      }
      continue;
    }
    const list = values(names[0]);
    if (isNumberType(type)) checkUnit(root, group, names[0], apiUnit[ForecastTypes[type].unit as keyof typeof apiUnit]);
    time.forEach((seconds, i) => {
      const at = fromUnixSeconds(seconds);
      const value = list[i] as number | null; // same length as time, checked above
      if (isNumberType(type)) out.push({ type, time: at, value, unit: ForecastTypes[type].unit, source });
      else out.push({ type, time: at, value: value === null ? null : (skyByCode.get(value) ?? Sky.unknown), source });
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

export const openMeteoProvider: Provider = {
  source: "openMeteo",
  // Always all 16 days in one request, whatever range is being viewed.
  async load(_timeRange, signal) {
    const res = await fetch(openMeteoUrl, { signal });
    if (!res.ok) throw new Error(`http: ${res.status}`);
    return parseOpenMeteo(await res.json());
  },
};
