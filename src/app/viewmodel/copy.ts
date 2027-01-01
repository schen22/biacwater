// All wording on screen (docs/system-design.md §5.2).
import type { Daylight, Sky, SourceId, Trend, UnitId } from "../model/enums.ts";
import type { HeroMetricId, ChartId } from "../model/presentation.ts";

export const NO_VALUE = "—";

export const metricLabels: Record<HeroMetricId, string> = {
  tide: "Tide", wind: "Wind", windGust: "Gusts", windDirection: "Direction", temperature: "Temperature", humidity: "Humidity",
  precipitationChance: "Chance of rain", precipitationAmount: "Rain", sky: "Sky", daylight: "Daylight",
};

export const skyWords: Record<Sky, string> = {
  clear: "Clear", partlyCloudy: "Partly cloudy", cloudy: "Cloudy", fog: "Fog", drizzle: "Drizzle",
  rain: "Rain", showers: "Showers", snow: "Snow", thunder: "Thunderstorm", unknown: NO_VALUE,
};

export const daylightWords: Record<Daylight, string> = { day: "Day", night: "Night" };

export const trendWords: Record<Trend, string> = { rising: "Rising", falling: "Falling", steady: "Steady" };

export const compassPoints = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
] as const;

/** Spoken units for screen readers: [one, many]. Degrees of direction are read as a compass name. */
export const unitWords: Record<UnitId, readonly [string, string]> = {
  knots: ["knot", "knots"], feet: ["foot", "feet"], fahrenheit: ["degree", "degrees"], celsius: ["degree", "degrees"],
  inches: ["inch", "inches"], percent: ["percent", "percent"], degrees: ["degree", "degrees"],
};

export const chartTitles: Record<ChartId, string> = {
  tide: "Tide", wind: "Wind & gusts", temperature: "Temperature", humidity: "Humidity", precipitation: "Rain",
};

export const tideWords = { highTide: "High", lowTide: "Low" } as const;
export const tideColumns = ["Tide", "Time", "Height"] as const;

/** The day summary's labels, in screen order. */
export const dayLabels = {
  rain: "Rain", highLow: "High / low", feelsLike: "Feels like", sun: "Sunrise / sunset", sky: "Sky", wind: "Wind", gusts: "Gusts", humidity: "Humidity",
} as const;

/** The 3-hour table: its title and column headers, in screen order. */
export const dayTableTitle = "Conditions every 3 hours";
export const dayTableColumns = ["Time", "Tide", "Wind", "Temp", "Weather"] as const;

export const maxGust = (speed: string): string => `max ${speed}`;
export const windFrom = (direction: string): string => `from ${direction}`;

/** The line under the table; the times are formatted, and left out before the first fetch. */
/** The times half of the table's update line; the linked source credits follow it in the markup. */
export const updateLine = (times?: { updated: string; refresh: string }): string =>
  times ? `Updated ${times.updated} · refreshes after ${times.refresh}` : "";

export const upTo = (value: string): string => `to ${value}`;

/** The line under a chart; the arguments are formatted values, and a missing second one is left out. */
export const chartSummaries = {
  temperature: (high: string, low: string): string => `High ${high} · Low ${low}`,
  precipitation: (total: string, chance?: string): string => `Total ${total}${chance ? ` · chance up to ${chance}` : ""}`,
  wind: (range: string, gust?: string): string => `${range}${gust ? ` · gusts ${upTo(gust)}` : ""}`,
  humidity: (range: string): string => `Daytime ${range}`,
} as const;

export const words = {
  today: "Today",
  nextHigh: "Next high",
  nextLow: "Next low",
  sunrise: "Sunrise",
  sunset: "Sunset",
  noData: "no data",
  noForecastTime: "No forecast for this time",
  noForecastDate: "No forecast for this date",
  datum: "Heights above MLLW",
  retry: "Retry",
  loading: "Loading…",
  asOf: "as of",
  couldntRefresh: "Couldn't refresh",
} as const;

export const loadFailed: Record<SourceId, string> = {
  noaa: "Couldn't load tides",
  openMeteo: "Couldn't load forecast",
};
