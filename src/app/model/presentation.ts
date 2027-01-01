// What appears on screen, keyed by forecast type (docs/system-design.md §5.4). All ids type-checked.
import type { ColorToken, IconId } from "./enums.ts";
import { ForecastTypes } from "./forecast-types.ts";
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
  humidity:            { icon: "drop" },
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
  /** Fixed y range so days compare at a glance (design system §6); the range before data arrives. */
  readonly yRange: readonly [number, number];
  /**
   * Fit the y range to the day's data instead (small-variance charts): padded by `pad`, snapped out to
   * `step`, at least `minSpan` tall; `floor` anchors the bottom (bars from 0).
   */
  readonly fit?: { readonly pad: number; readonly step: number; readonly minSpan: number; readonly floor?: number };
}

export const Charts = {
  tide:          { series: [{ type: "tide", style: "area", color: "tide" }], marks: ["highTide", "lowTide"], night: true, yRange: [-2, 10] },
  wind:          { series: [{ type: "wind", style: "bars", color: "wind" }, { type: "windGust", style: "line", color: "gust" }], arrows: "windDirection", night: true, yRange: [0, 30] },
  temperature:   { series: [{ type: "temperature", style: "line", color: "temp" }], night: true, yRange: [30, 100], fit: { pad: 2, step: 5, minSpan: 10 } },
  humidity:      { series: [{ type: "humidity", style: "line", color: "humidity" }], night: true, yRange: [0, 100] },
  precipitation: { series: [{ type: "precipitationAmount", style: "bars", color: "precip" }], yRange: [0, 0.5], fit: { pad: 0.01, step: 0.05, minSpan: 0.1, floor: 0 } },
} as const satisfies Record<string, ChartDef>;

/** The source a chart's data comes from (its first series'), for the source link under it. */
export const chartSource = (id: ChartId) => ForecastTypes[Charts[id].series[0].type].source;
export type ChartId = keyof typeof Charts;
