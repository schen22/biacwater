// Every component in every state (docs/design-system.md § Checks 1); the compiler wants them all.
import { LoadState, Sources } from "../model/enums.ts";
import { loadFailed, metricLabels, NO_VALUE, tideColumns, words } from "../viewmodel/copy.ts";
import type { HeroMetricVM, SelectionVM, SourceVM, Status, TableVM } from "../viewmodel/types.ts";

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
