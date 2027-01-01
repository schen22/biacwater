// State and view-model shapes (docs/system-design.md §5.1–5.2).
import type { ColorToken, IconId, LoadState, Sky, SourceId, Trend } from "../model/enums.ts";
import type { NumberTypeId } from "../model/forecast-types.ts";
import type { ChartId, ChartSeriesDef } from "../model/presentation.ts";
import type { DayKey, Instant, Selection, TimeRange } from "../model/types.ts";

export interface AppState {
  readonly selection: Selection;
  /** A whole minute inside the selected time range. */
  readonly cursor: Instant;
  /** The cursor tracks the clock. */
  readonly followNow: boolean;
}

export interface Status {
  readonly state: LoadState;
  /** "as of 7:42 AM", "Couldn't load forecast". */
  readonly note?: string;
}

export interface HeroMetricVM {
  readonly text: {
    readonly label: string;
    readonly value: string;
    /** Carries its own leading separator: " ft" (thin space), "°F", "%"; "" when there is none. */
    readonly unit: string;
    readonly detail?: string;
    /** Why the value is "—", for hover and focus. */
    readonly reason?: string;
    /** The trend in words: "Rising". */
    readonly trend?: string;
  };
  readonly trend?: Trend;
  readonly icon: IconId;
  /** Wind direction only: the arrow points downwind. */
  readonly rotateDeg?: number;
  readonly status: Status;
  readonly sourceUrl: string;
}

/** One day's figures, numbers only; null when there is no data. */
export interface DayStats {
  readonly rainTotal: number | null;
  readonly rainChanceMax: number | null;
  readonly tempHigh: number | null;
  readonly tempLow: number | null;
  /** First sunrise in the range and the sunset after it. */
  readonly sunrise: Instant | null;
  readonly sunset: Instant | null;
  /** "Feels like" (apparent temperature) high and low. */
  readonly feelsHigh: number | null;
  readonly feelsLow: number | null;
  /** The most severe condition of the day. */
  readonly sky: Sky | null;
  readonly windMin: number | null;
  readonly windMax: number | null;
  readonly gustMax: number | null;
  /** Daytime only. */
  readonly humidityMin: number | null;
  readonly humidityMax: number | null;
}

export interface DaySummaryVM {
  readonly items: readonly { readonly label: string; readonly value: string }[];
  readonly status: Status;
}

/** One 3-hour row of the day table; every string is ready to show. */
export interface DayTableRowVM {
  readonly time: string;
  /** Height at the row start. */
  readonly tide: string;
  readonly trend?: Trend;
  /** The trend in words; "" when there is none. */
  readonly trendWord: string;
  /** "High 2:15 PM · 5.1 ft" when a high or low falls in the window, else "". */
  readonly extreme: string;
  readonly wind: string;
  /** The arrow points downwind. */
  readonly rotateDeg?: number;
  /** "from E", for screen readers; "" when unknown. */
  readonly windFrom: string;
  /** "max 12": the window's highest gust. */
  readonly gust: string;
  readonly temp: string;
  readonly sky: string;
  /** The icon for `sky`; null with no reading. */
  readonly skyIcon: IconId | null;
  /** "0.05 in · 63%"; "" when no rain falls in the window. */
  readonly rain: string;
  /** Now is inside the window. */
  readonly current: boolean;
}

export interface DayTableVM {
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly DayTableRowVM[];
  /** When the forecast was fetched, when it refreshes, and where it comes from. */
  readonly updated: string;
  readonly status: Status;
}

/** The hover card and the range input. */
export interface CursorVM {
  readonly t: Instant;
  readonly label: string;
  readonly isNow: boolean;
  readonly min: Instant;
  readonly max: Instant;
  readonly ariaValueText: string;
  readonly rows: HeroMetricVM[];
}

export interface ChartSeriesVM {
  readonly type: NumberTypeId;
  readonly style: ChartSeriesDef["style"];
  readonly color: ColorToken;
  readonly points: readonly (readonly [Instant, number | null])[];
}

export interface ChartVM {
  readonly id: ChartId;
  readonly timeRange: TimeRange;
  readonly title: string;
  readonly series: ChartSeriesVM[];
  /** x-axis ticks: every 3 Pacific wall-clock hours. */
  readonly ticks: { readonly t: Instant; readonly label: string }[];
  readonly marks: { readonly t: Instant; readonly value: number; readonly label: string }[];
  readonly arrows?: { readonly t: Instant; readonly rotateDeg: number }[];
  readonly night: TimeRange[];
  readonly yRange: [number, number];
  /** Present when now is inside the time range. */
  readonly now?: Instant;
  /** The day's figures in one line; the tide chart has its table instead. */
  readonly summary?: string;
  readonly status: Status;
  readonly sourceUrl: string;
}

export interface SelectionVM {
  readonly startDay: DayKey;
  readonly days: number;
  readonly label: string;
  readonly isToday: boolean;
  readonly min: DayKey;
  readonly max: DayKey;
  readonly prev?: DayKey;
  readonly next?: DayKey;
}

export interface TableVM {
  readonly columns: string[];
  readonly rows: string[][];
  readonly status: Status;
}

export interface SourceVM {
  readonly id: SourceId;
  readonly name: string;
  readonly url: string;
  readonly compareUrl?: string;
  readonly status: Status;
}
