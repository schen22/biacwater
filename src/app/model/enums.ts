// Small lookup tables (docs/system-design.md §3.2). Each is an `as const` object; its type is derived
// from it, so adding an entry is the only step and the compiler lists every place that must handle it.

export const Units = {
  knots: { symbol: "kt" },
  feet: { symbol: "ft" },
  fahrenheit: { symbol: "°F" },
  celsius: { symbol: "°C" },
  inches: { symbol: "in" },
  percent: { symbol: "%" },
  degrees: { symbol: "°" },
} as const satisfies Record<string, { symbol: string }>;
export type UnitId = keyof typeof Units;

export const Sources = {
  noaa: {
    name: "NOAA Tides & Currents",
    url: "https://tidesandcurrents.noaa.gov/stationhome.html?id=9414523",
    compareUrl: "https://freetides.com/california/san-francisco-bay/redwood-city-wharf-5",
  },
  openMeteo: {
    name: "Open-Meteo",
    url: "https://open-meteo.com/",
    compareUrl: "https://www.windfinder.com/forecast/redwood_city_wharf_5",
  },
} as const satisfies Record<string, { name: string; url: string; compareUrl?: string }>;
export type SourceId = keyof typeof Sources;

export const Sky = {
  clear: "clear", partlyCloudy: "partlyCloudy", cloudy: "cloudy", fog: "fog", drizzle: "drizzle",
  rain: "rain", showers: "showers", snow: "snow", thunder: "thunder", unknown: "unknown",
} as const;
export type Sky = (typeof Sky)[keyof typeof Sky];

export const Daylight = { day: "day", night: "night" } as const;
export type Daylight = (typeof Daylight)[keyof typeof Daylight];

/** How to fill minutes between readings (§3.4). */
export const Between = {
  line: "line", shortestTurn: "shortestTurn", hourEnding: "hourEnding", hold: "hold", none: "none",
} as const;
export type Between = (typeof Between)[keyof typeof Between];

export const Trend = { rising: "rising", falling: "falling", steady: "steady" } as const;
export type Trend = (typeof Trend)[keyof typeof Trend];

export const LoadState = { loading: "loading", fresh: "fresh", stale: "stale", error: "error" } as const;
export type LoadState = (typeof LoadState)[keyof typeof LoadState];

export const LoadError = { timeout: "timeout", http: "http", parse: "parse", offline: "offline" } as const;
export type LoadError = (typeof LoadError)[keyof typeof LoadError];

export const TimeStyle = { clock: "clock", day: "day", full: "full", tick: "tick", short: "short" } as const;
export type TimeStyle = (typeof TimeStyle)[keyof typeof TimeStyle];

export const Icons = {
  wave: "i-wave", wind: "i-wind", gust: "i-gust", arrow: "i-arrow", thermometer: "i-thermometer",
  drop: "i-drop", rain: "i-rain", cloud: "i-cloud", sun: "i-sun",
} as const satisfies Record<string, string>;
export type IconId = keyof typeof Icons;

export const ChartColors = {
  tide: "--c-tide", wind: "--c-wind", gust: "--c-gust", temp: "--c-temp", precip: "--c-precip", humidity: "--c-humidity",
} as const satisfies Record<string, `--${string}`>;
export type ColorToken = keyof typeof ChartColors;

export type CategoryValue = Sky | Daylight;
