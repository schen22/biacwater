// Every component in every state (docs/design-system.md § Checks 1); the compiler wants them all.
import { LoadState, Sources } from "../model/enums.ts";
import { dayLabels, dayTableColumns, dayTableTitle, loadFailed, maxGust, metricLabels, NO_VALUE, tideColumns, updateLine, windFrom, words } from "../viewmodel/copy.ts";
import type { ChartVM, CursorVM, DaySummaryVM, DayTableRowVM, DayTableVM, HeroMetricVM, SelectionVM, SourceVM, Status, TableVM } from "../viewmodel/types.ts";

export type FixtureState = LoadState | "missing";

export const statusNote: Record<FixtureState, Status> = {
  loading: { state: LoadState.loading, note: words.loading },
  fresh: { state: LoadState.fresh },
  stale: { state: LoadState.stale, note: "as of 7:42 AM" },
  error: { state: LoadState.error, note: loadFailed.openMeteo },
  missing: { state: LoadState.fresh, note: words.noForecastDate },
};

const wind = (status: Status, text: Partial<HeroMetricVM["text"]> = {}, rotateDeg?: number): HeroMetricVM => ({
  icon: "arrow", status, sourceUrl: Sources.openMeteo.url,
  text: { label: metricLabels.windDirection, value: NO_VALUE, unit: "", ...text },
  ...(rotateDeg !== undefined && { rotateDeg }),
});

export const heroMetric: Record<FixtureState, HeroMetricVM> = {
  loading: wind(statusNote.loading),
  fresh: wind(statusNote.fresh, { value: "E" }, 268),
  stale: wind(statusNote.stale, { value: "E" }, 268),
  error: wind(statusNote.error),
  missing: wind(statusNote.fresh, { reason: words.noForecastTime }),
};

const table = (status: Status, rows: string[][]): TableVM => ({ columns: [...tideColumns], rows, status });
const tides = [["High", "6:28 AM", "8.1\u2009ft"], ["Low", "1:02 PM", "−0.4\u2009ft"]];

export const dataTable: Record<FixtureState, TableVM> = {
  loading: table(statusNote.loading, []),
  fresh: table(statusNote.fresh, tides),
  stale: table(statusNote.stale, tides),
  error: table({ state: LoadState.error, note: loadFailed.noaa }, []),
  missing: table(statusNote.missing, []),
};

const dayItems = (values: readonly string[]): DaySummaryVM["items"] =>
  Object.values(dayLabels).map((label, i) => ({ label, value: values[i] ?? NO_VALUE }));
const dayValues = ["0.24\u2009in", "55°F / 46°F", "50°F / 41°F", "7:23 AM / 5:00 PM", "Rain", "2–9\u2009kt", "to 19\u2009kt", "55–80%"];

export const daySummary: Record<FixtureState, DaySummaryVM> = {
  loading: { status: statusNote.loading, items: dayItems([]) },
  fresh: { status: statusNote.fresh, items: dayItems(dayValues) },
  stale: { status: statusNote.stale, items: dayItems(dayValues) },
  error: { status: statusNote.error, items: dayItems([]) },
  missing: { status: statusNote.missing, items: dayItems([]) },
};

const blankRow: DayTableRowVM = {
  time: "4a", tide: NO_VALUE, trendWord: "", extreme: "", wind: NO_VALUE, windFrom: "",
  gust: maxGust(NO_VALUE), temp: NO_VALUE, sky: NO_VALUE, skyIcon: null, rain: "", current: false,
};
const fullRow: DayTableRowVM = {
  time: "1p", tide: "4.5\u2009ft", trend: "rising", trendWord: "Rising", extreme: "High 2:15 PM · 5.1\u2009ft",
  wind: "7\u2009kt", rotateDeg: 268, windFrom: windFrom("E"), gust: maxGust("12"), temp: "49°F",
  sky: "Partly cloudy", skyIcon: "sun", rain: "0.05\u2009in · 63%", current: true,
};
const threeHourly = (status: Status, row: DayTableRowVM, updated = updateLine({ updated: "9:41 AM", refresh: "10:11 AM" })): DayTableVM =>
  ({ title: dayTableTitle, columns: dayTableColumns, rows: Array.from({ length: 6 }, () => row), updated, status });

export const dayTable: Record<FixtureState, DayTableVM> = {
  loading: threeHourly(statusNote.loading, blankRow, updateLine()),
  fresh: threeHourly(statusNote.fresh, fullRow),
  stale: threeHourly(statusNote.stale, fullRow),
  error: threeHourly(statusNote.error, blankRow, updateLine()),
  missing: threeHourly(statusNote.missing, blankRow),
};

const sources = (status: Status): SourceVM[] => [
  { id: "noaa", ...Sources.noaa, status },
  { id: "openMeteo", ...Sources.openMeteo, status },
];

export const sourceList: Record<FixtureState, SourceVM[]> = {
  loading: sources(statusNote.loading),
  fresh: sources(statusNote.fresh),
  stale: sources(statusNote.stale),
  error: sources(statusNote.error),
  missing: sources(statusNote.missing),
};

const day = (d: string) => d as SelectionVM["startDay"];
const selection = (startDay: string, label: string, prev?: string, next?: string): SelectionVM => ({
  startDay: day(startDay), days: 1, label, isToday: !prev, min: day("2026-12-31"), max: day("2027-01-15"),
  ...(prev && { prev: day(prev) }),
  ...(next && { next: day(next) }),
});

export const dateBar: Record<"first" | "middle" | "last", SelectionVM> = {
  first: selection("2026-12-31", `${words.today} · Thu, Dec 31`, undefined, "2027-01-01"),
  middle: selection("2027-01-05", "Tue, Jan 5", "2027-01-04", "2027-01-06"),
  last: selection("2027-01-15", "Fri, Jan 15", "2027-01-14"),
};

const at = (ms: number) => ms as ChartVM["timeRange"]["start"];
const HOUR = 3_600_000;
const chart = (status: Status, series: ChartVM["series"]): ChartVM => ({
  id: "wind", title: "Wind & gusts · kt", timeRange: { start: at(0), end: at(24 * HOUR) }, series,
  ticks: [{ t: at(0), label: "12a" }], marks: [], night: [], yRange: [0, 30], status, sourceUrl: Sources.openMeteo.url,
  ...(series.length > 0 && { summary: "8–12\u2009kt · gusts to 18\u2009kt" }),
});
const windSeries: ChartVM["series"] = [
  { type: "wind", style: "bars", color: "wind", points: [[at(0), 8], [at(HOUR), null], [at(2 * HOUR), 12]] },
  { type: "windGust", style: "line", color: "gust", points: [[at(0), 14], [at(1.5 * HOUR), 15], [at(2 * HOUR), 18]] },
];

export const timeChart: Record<FixtureState, ChartVM> = {
  loading: chart(statusNote.loading, []),
  fresh: chart(statusNote.fresh, windSeries),
  stale: chart(statusNote.stale, windSeries),
  error: chart(statusNote.error, []),
  missing: chart(statusNote.missing, []),
};

const cursorAt = (status: Status, row: HeroMetricVM): CursorVM => ({
  t: at(8 * HOUR), label: "8:00 AM", isNow: false, min: at(0), max: at(24 * HOUR - 60_000),
  ariaValueText: "8:00 AM", rows: [row],
});

export const hoverCard: Record<FixtureState, CursorVM> = {
  loading: cursorAt(statusNote.loading, heroMetric.loading),
  fresh: cursorAt(statusNote.fresh, heroMetric.fresh),
  stale: cursorAt(statusNote.stale, heroMetric.stale),
  error: cursorAt(statusNote.error, heroMetric.error),
  missing: cursorAt(statusNote.fresh, heroMetric.missing),
};
