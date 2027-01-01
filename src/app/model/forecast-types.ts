// One definition per thing we show (docs/system-design.md §3.1). Wording lives in viewmodel/copy.ts.
import type { Between, SourceId, UnitId } from "./enums.ts";

export type ForecastTypeDef =
  | {
      readonly kind: "number";
      readonly unit: UnitId;
      readonly decimals: number;
      readonly between: Between;
      readonly source: SourceId;
      readonly show?: "compass";
      readonly datum?: "MLLW";
    }
  | {
      readonly kind: "category";
      readonly values: "Sky" | "Daylight";
      readonly between: Between;
      readonly source: SourceId;
    };

export const ForecastTypes = {
  wind:                { kind: "number",   unit: "knots",      decimals: 0, between: "line",         source: "openMeteo" },
  windGust:            { kind: "number",   unit: "knots",      decimals: 0, between: "line",         source: "openMeteo" },
  windDirection:       { kind: "number",   unit: "degrees",    decimals: 0, between: "shortestTurn", source: "openMeteo", show: "compass" },
  tide:                { kind: "number",   unit: "feet",       decimals: 1, between: "line",         source: "noaa", datum: "MLLW" },
  highTide:            { kind: "number",   unit: "feet",       decimals: 1, between: "none",         source: "noaa" },
  lowTide:             { kind: "number",   unit: "feet",       decimals: 1, between: "none",         source: "noaa" },
  temperature:         { kind: "number",   unit: "fahrenheit", decimals: 0, between: "line",         source: "openMeteo" },
  apparentTemperature: { kind: "number",   unit: "fahrenheit", decimals: 0, between: "line",         source: "openMeteo" },
  humidity:            { kind: "number",   unit: "percent",    decimals: 0, between: "line",         source: "openMeteo" },
  precipitationChance: { kind: "number",   unit: "percent",    decimals: 0, between: "hourEnding",   source: "openMeteo" },
  precipitationAmount: { kind: "number",   unit: "inches",     decimals: 2, between: "hourEnding",   source: "openMeteo" },
  sky:                 { kind: "category", values: "Sky",      between: "hourEnding",                source: "openMeteo" },
  daylight:            { kind: "category", values: "Daylight", between: "hold",                      source: "openMeteo" },
} as const satisfies Record<string, ForecastTypeDef>;

export type ForecastTypeId = keyof typeof ForecastTypes;
export type NumberTypeId = {
  [K in ForecastTypeId]: (typeof ForecastTypes)[K]["kind"] extends "number" ? K : never;
}[ForecastTypeId];
export type CategoryTypeId = Exclude<ForecastTypeId, NumberTypeId>;
/** The forecast types a given source supplies; a provider's field map must cover exactly these. */
export type TypesFrom<S extends SourceId> = {
  [K in ForecastTypeId]: (typeof ForecastTypes)[K]["source"] extends S ? K : never;
}[ForecastTypeId];

export const forecastTypeIds = Object.keys(ForecastTypes) as ForecastTypeId[];
export const isNumberType = (t: ForecastTypeId): t is NumberTypeId => ForecastTypes[t].kind === "number";
