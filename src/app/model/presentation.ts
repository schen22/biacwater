// What appears on screen, keyed by forecast type (docs/system-design.md §5.4). All ids type-checked.
import type { ColorToken, IconId } from "./enums.ts";
import type { ForecastTypeId, NumberTypeId } from "./forecast-types.ts";

export interface HeroMetricDef {
  readonly icon: IconId;
  readonly trend?: true;
  readonly detail?: "nextTide" | "sunTimes";
}

export const HeroMetrics = {
  tide:                { icon: "wave", trend: true, detail: "nextTide" },
  wind:                { icon: "wind" },
  windGust:            { icon: "gust" },
  windDirection:       { icon: "arrow" },
  temperature:         { icon: "thermometer" },
  precipitationChance: { icon: "drop" },
  precipitationAmount: { icon: "rain" },
  sky:                 { icon: "cloud" },
  daylight:            { icon: "sun", detail: "sunTimes" },
} as const satisfies Partial<Record<ForecastTypeId, HeroMetricDef>>;
export type HeroMetricId = keyof typeof HeroMetrics;
export const heroMetricIds = Object.keys(HeroMetrics) as HeroMetricId[];

export interface ChartSeriesDef {
  readonly type: NumberTypeId;
  readonly style: "area" | "bars" | "line";
  readonly color: ColorToken;
}
export interface ChartDef {
  readonly series: readonly ChartSeriesDef[];
  readonly marks?: readonly NumberTypeId[];
  readonly arrows?: NumberTypeId;
  readonly night?: true;
  /** Fixed y range so days compare at a glance (design system §6). */
  readonly yRange: readonly [number, number];
}

export const Charts = {
  tide:          { series: [{ type: "tide", style: "area", color: "tide" }], marks: ["highTide", "lowTide"], night: true, yRange: [-2, 10] },
  wind:          { series: [{ type: "wind", style: "bars", color: "wind" }, { type: "windGust", style: "line", color: "gust" }], arrows: "windDirection", night: true, yRange: [0, 30] },
  temperature:   { series: [{ type: "temperature", style: "line", color: "temp" }], night: true, yRange: [30, 100] },
  precipitation: { series: [{ type: "precipitationAmount", style: "bars", color: "precip" }], yRange: [0, 0.5] },
} as const satisfies Record<string, ChartDef>;
export type ChartId = keyof typeof Charts;
