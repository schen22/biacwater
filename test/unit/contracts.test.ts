// Contracts from docs/system-design.md §3 and §5.4. The @ts-expect-error lines are compile-time
// tests: `tsc` (in both gates) fails if any of them stops being an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ForecastTypes, forecastTypeIds, type ForecastTypeDef, type NumberTypeId, type TypesFrom } from "../../src/app/model/forecast-types.ts";
import { Units, Sources } from "../../src/app/model/enums.ts";
import { HeroMetrics, Charts, type HeroMetricDef } from "../../src/app/model/presentation.ts";
import type { Forecast } from "../../src/app/model/types.ts";

test("enums: 13 forecast types; number types name a known unit, all name a known source", () => {
  assert.equal(forecastTypeIds.length, 13);
  for (const id of forecastTypeIds) {
    const def: ForecastTypeDef = ForecastTypes[id];
    assert.ok(def.source in Sources, id);
    if (def.kind === "number") assert.ok(def.unit in Units, id);
  }
});

test("presentation: hero metrics and charts name existing number/forecast types", () => {
  for (const id of Object.keys(HeroMetrics)) assert.ok(id in ForecastTypes, id);
  for (const [id, c] of Object.entries(Charts)) {
    for (const s of c.series) assert.equal(ForecastTypes[s.type].kind, "number", id);
  }
});

// Compile-time guards (checked by tsc, not at runtime).
// @ts-expect-error sky is a category type, not a number type
const notNumber: NumberTypeId = "sky";
// @ts-expect-error a number forecast can't carry a category value
const badValue: Forecast = { type: "tide", time: 0 as never, value: "fog", unit: "feet", source: "noaa" };
// @ts-expect-error unknown type in a hero-metric registry
const badHero = { tidal: { icon: "wave" } } as const satisfies Partial<Record<keyof typeof ForecastTypes, HeroMetricDef>>;
// @ts-expect-error a provider field map must cover every one of its types (daylight missing)
const partialMap: Record<TypesFrom<"openMeteo">, string> = { wind: "", windGust: "", windDirection: "", temperature: "", precipitationChance: "", precipitationAmount: "", sky: "" };
void [notNumber, badValue, badHero, partialMap];
