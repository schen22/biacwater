// Pure derivations from state and data (docs/system-design.md §5.3).
import { Daylight, LoadState, Sky, Sources } from "../model/enums.ts";
import type { IconId, SourceId } from "../model/enums.ts";
import { ForecastTypes, isNumberType } from "../model/forecast-types.ts";
import { categoryAt, forecastsIn, MAX_GAP, nextOf, trendAt, valueAt } from "../model/lookup.ts";
import { Charts, HeroMetrics, heroMetricIds } from "../model/presentation.ts";
import type { ChartDef, ChartId, HeroMetricDef, HeroMetricId } from "../model/presentation.ts";
import { asInstant, dayKeyOf, dayRange, formatTime, hourOf, MINUTE, toMinute } from "../model/time.ts";
import type { CategoryForecast, DayKey, ForecastSet, Instant, NumberForecast, Selection, TimeRange } from "../model/types.ts";
import { FRESH_MS } from "../service/cache.ts";
import { chartSummaries, chartTitles, dayLabels, daylightWords, dayTableColumns, dayTableTitle, maxGust, metricLabels, NO_VALUE, skyWords, tideColumns, tideWords, trendWords, updateLine, upTo, windFrom, words } from "./copy.ts";
import { compassName, downwind, formatNumber, formatRange, formatStatus, formatWhen, spoken, unitSuffix, unitSymbol, withUnit } from "./format.ts";
import type { AppState, ChartVM, CursorVM, DayStats, DaySummaryVM, DayTableRowVM, DayTableVM, HeroMetricVM, SelectionVM, SourceVM, Status, TableVM } from "./types.ts";

/** Today and the 15 days after it: as far as the forecast goes. */
export const AVAILABLE_DAYS = 16;
const ARROW_EVERY = 180 * MINUTE;
const TICK_HOURS = 3;
/** The longest native step: how far past the range a line's closing reading may be. */
const MAX_STEP = 60 * MINUTE;
/** Readings further apart than this are a gap in the data. */

/** Remembers the last call: the same arguments (by identity) return the same result. */
function lastCall<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | undefined;
  return (...args) => {
    if (last && args.length === last.args.length && args.every((a, i) => a === last!.args[i])) return last.result;
    last = { args, result: fn(...args) };
    return last.result;
  };
}

export const selectTimeRange = (state: AppState): TimeRange => dayRange(state.selection.startDay, state.selection.days);

export const selectAvailable = (now: Instant): TimeRange => dayRange(dayKeyOf(now), AVAILABLE_DAYS);

const dayBefore = (day: DayKey): DayKey => dayKeyOf(asInstant(dayRange(day, 1).start - 1));
const dayAfter = (day: DayKey): DayKey => dayKeyOf(dayRange(day, 1).end);

const selectionVM = lastCall((selection: Selection, today: DayKey): SelectionVM => {
  const { startDay, days } = selection;
  // The last start day that keeps the whole selection inside the available days.
  const max = dayKeyOf(asInstant(dayRange(today, AVAILABLE_DAYS - days + 1).end - 1));
  const isToday = startDay === today;
  const date = formatTime(dayRange(startDay, 1).start, "day");
  return {
    startDay, days, isToday, min: today, max,
    label: isToday ? `${words.today} · ${date}` : date,
    ...(startDay > today && { prev: dayBefore(startDay) }),
    ...(startDay < max && { next: dayAfter(startDay) }),
  };
});

export const selectSelection = (state: AppState, now: Instant): SelectionVM => selectionVM(state.selection, dayKeyOf(now));

const statusOf = (set: ForecastSet, source: SourceId, now: Instant): Status => formatStatus(source, set.status[source], now);

/** The source's status, noting when it is fresh yet has no reading for the selected dates. */
function rangeStatus(set: ForecastSet, source: SourceId, hasData: boolean, now: Instant): Status {
  const status = statusOf(set, source, now);
  const arrived = status.state === LoadState.fresh || status.state === LoadState.stale;
  if (!arrived || hasData) return status;
  // Cached data keeps its "as of" note beside the empty-date one.
  return { ...status, note: status.note ? `${words.noForecastDate} · ${status.note}` : words.noForecastDate };
}

/** The hover reason for a "—" (DS §4): only when the data arrived; loading and error speak through the status note. */
const missing = (value: string, status: Status): { reason?: string } =>
  value === NO_VALUE && (status.state === LoadState.fresh || status.state === LoadState.stale) ? { reason: words.noForecastTime } : {};

function nextTide(set: ForecastSet, t: Instant): string | undefined {
  const next = nextOf(set, ["highTide", "lowTide"], t);
  if (!next || next.value === null) return undefined;
  const name = next.type === "highTide" ? words.nextHigh : words.nextLow;
  // DS §5: a time outside the selected day shows its date (views are one day, so the cursor's day).
  const when = formatTime(next.time, dayKeyOf(next.time) === dayKeyOf(t) ? "clock" : "full");
  return `${name} ${when} · ${withUnit(next.type, next.value)}`;
}

/** Sunrise and sunset of the Pacific day `t` falls on. */
function sunTimes(set: ForecastSet, t: Instant): string | undefined {
  const today = forecastsIn(set, "daylight", dayRange(dayKeyOf(t), 1)) as readonly CategoryForecast[];
  const parts = ([[Daylight.day, words.sunrise], [Daylight.night, words.sunset]] as const).flatMap(([value, name]) => {
    const found = today.find((f) => f.value === value);
    return found ? [`${name} ${formatTime(found.time, "clock")}`] : [];
  });
  return parts.length ? parts.join(" · ") : undefined;
}

function heroMetric(set: ForecastSet, id: HeroMetricId, t: Instant, now: Instant): HeroMetricVM {
  const def: HeroMetricDef = HeroMetrics[id];
  const type = ForecastTypes[id];
  const label = metricLabels[id];
  const detail = def.detail === "nextTide" ? nextTide(set, t) : def.detail === "sunTimes" ? sunTimes(set, t) : undefined;
  const base = { icon: def.icon, status: statusOf(set, type.source, now), sourceUrl: Sources[type.source].url };
  const extra = detail === undefined ? {} : { detail };

  if (!isNumberType(id)) {
    const category = categoryAt(set, id, t);
    const value = category === null ? NO_VALUE : category === "day" || category === "night" ? daylightWords[category] : skyWords[category];
    return { ...base, text: { label, value, unit: "", ...missing(value, base.status), ...extra } };
  }
  const number = valueAt(set, id, t);
  if ("show" in type) {
    const value = number === null ? NO_VALUE : compassName(Math.round(number));
    const text = { label, value, unit: "", ...missing(value, base.status), ...extra };
    return { ...base, text, ...(number !== null && { rotateDeg: downwind(number) }) };
  }
  const trend = def.trend ? trendAt(set, id, t) : null;
  const value = formatNumber(id, number);
  const unit = number === null ? "" : unitSuffix(id);
  const text = { label, value, unit, ...missing(value, base.status), ...extra };
  return { ...base, text: { ...text, ...(trend && { trend: trendWords[trend] }) }, ...(trend && { trend }) };
}

const heroMetrics = (set: ForecastSet, ids: readonly HeroMetricId[], t: Instant, now: Instant): HeroMetricVM[] =>
  ids.map((id) => heroMetric(set, id, t, now));

// One cache per id list, so containers showing different metrics don't evict each other.
// Callers pass constant arrays (a fresh literal per call would miss every time).
const heroCaches = new WeakMap<readonly HeroMetricId[], typeof heroMetrics>();

export function selectHeroMetrics(state: AppState, set: ForecastSet, now: Instant, ids: readonly HeroMetricId[] = heroMetricIds): HeroMetricVM[] {
  let cached = heroCaches.get(ids);
  if (!cached) heroCaches.set(ids, (cached = lastCall(heroMetrics)));
  return cached(set, ids, state.cursor, toMinute(now));
}

/** "tide 2.9 feet": unit words, not symbols, for screen readers. */
function spokenRow(id: HeroMetricId, row: HeroMetricVM): string {
  const value = isNumberType(id) && !("show" in ForecastTypes[id])
    ? spoken(id, row.text.value)
    : row.text.value === NO_VALUE ? words.noData : row.text.value;
  const trend = row.text.trend ? ` ${row.text.trend.toLowerCase()}` : "";
  return `${row.text.label.toLowerCase()} ${value}${trend}`;
}

function cursorVMOf(state: AppState, set: ForecastSet, rowIds: readonly HeroMetricId[], nowMinute: Instant): CursorVM {
  const t = state.cursor;
  const { start, end } = selectTimeRange(state);
  const label = formatTime(t, dayKeyOf(t) === dayKeyOf(nowMinute) ? "clock" : "full");
  // Not the memoised hero list: the two would evict each other on every drag step.
  const rows = heroMetrics(set, rowIds, t, nowMinute);
  return {
    t, label, rows,
    isNow: t === nowMinute,
    min: start,
    max: asInstant(end - MINUTE),
    ariaValueText: [label, ...rows.map((row, i) => spokenRow(rowIds[i]!, row))].join(", "),
  };
}

/** One cache per row list: the sliders and each hover card ask with their own (§5.3). */
const cursorCaches = new WeakMap<readonly HeroMetricId[], typeof cursorVMOf>();
function cursorVM(state: AppState, set: ForecastSet, rowIds: readonly HeroMetricId[], nowMinute: Instant): CursorVM {
  let cached = cursorCaches.get(rowIds);
  if (!cached) cursorCaches.set(rowIds, (cached = lastCall(cursorVMOf)));
  return cached(state, set, rowIds, nowMinute);
}

export const selectCursor = (state: AppState, set: ForecastSet, rowIds: readonly HeroMetricId[], now: Instant): CursorVM =>
  cursorVM(state, set, rowIds, toMinute(now));

const numbersIn = (set: ForecastSet, type: NumberForecast["type"], range: TimeRange): readonly NumberForecast[] =>
  forecastsIn(set, type, range) as readonly NumberForecast[];

/** Night spans inside the range, from the state at its start and each sunrise/sunset after. */
function nightSpans(set: ForecastSet, { start, end }: TimeRange): TimeRange[] {
  const spans: TimeRange[] = [];
  let since = categoryAt(set, "daylight", start) === Daylight.night ? start : null;
  for (const change of forecastsIn(set, "daylight", { start, end }) as readonly CategoryForecast[]) {
    if (change.value === Daylight.night) since ??= change.time;
    else if (since !== null) {
      if (change.time > since) spans.push({ start: since, end: change.time });
      since = null;
    }
  }
  if (since !== null) spans.push({ start: since, end });
  return spans;
}

/** Least severe first: a day is named for its worst hour, as Open-Meteo's daily weather code is. */
const SEVERITY: readonly Sky[] = [
  Sky.unknown, Sky.clear, Sky.partlyCloudy, Sky.cloudy, Sky.fog, Sky.drizzle, Sky.showers, Sky.rain, Sky.snow, Sky.thunder,
];

const valuesOf = (readings: readonly NumberForecast[]): number[] => readings.flatMap((f) => (f.value === null ? [] : [f.value]));
const least = (values: readonly number[]): number | null => (values.length ? Math.min(...values) : null);
const most = (values: readonly number[]): number | null => (values.length ? Math.max(...values) : null);

function statsIn(set: ForecastSet, start: Instant, end: Instant): DayStats {
  const range = { start, end };
  // An hourly total is stamped at the end of its hour, so the day's hours are those in (start, end].
  const hours = { start: asInstant(start + 1), end: asInstant(end + 1) };
  const values = (type: NumberForecast["type"], within: TimeRange = range) => valuesOf(numbersIn(set, type, within));

  const rain = values("precipitationAmount", hours);
  const temperature = values("temperature");
  const feels = values("apparentTemperature");
  const wind = values("wind");
  const sky = (forecastsIn(set, "sky", hours) as readonly CategoryForecast[])
    .flatMap((f) => (f.value === null ? [] : [f.value as Sky]))
    .reduce<Sky | null>((worst, next) => (worst === null || SEVERITY.indexOf(next) > SEVERITY.indexOf(worst) ? next : worst), null);
  // Daytime is what no night span covers; with no sunrise or sunset to go by, the whole range.
  const nights = forecastsIn(set, "daylight", range).length ? nightSpans(set, range) : [];
  const humidity = valuesOf(
    numbersIn(set, "humidity", range).filter((f) => !nights.some((night) => f.time >= night.start && f.time < night.end)),
  );

  const daylight = forecastsIn(set, "daylight", range) as readonly CategoryForecast[];
  const sunrise = daylight.find((f) => f.value === "day")?.time ?? null;
  const sunset = daylight.find((f) => f.value === "night" && (sunrise === null || f.time > sunrise))?.time ?? null;

  return {
    sunrise,
    sunset,
    rainTotal: rain.length ? rain.reduce((sum, amount) => sum + amount, 0) : null,
    rainChanceMax: most(values("precipitationChance", hours)),
    tempHigh: most(temperature),
    tempLow: least(temperature),
    feelsHigh: most(feels),
    feelsLow: least(feels),
    sky,
    windMin: least(wind),
    windMax: most(wind),
    gustMax: most(values("windGust")),
    humidityMin: least(humidity),
    humidityMax: most(humidity),
  };
}

const dayStats = lastCall(statsIn);

/** Shared by the day summary and the chart lines, so the figures are computed once. */
export const selectDayStats = (set: ForecastSet, { start, end }: TimeRange): DayStats => dayStats(set, start, end);

const daySummary = lastCall((set: ForecastSet, start: Instant, end: Instant, nowMinute: Instant): DaySummaryVM => {
  const s = dayStats(set, start, end);
  const highLow = s.tempHigh === null ? NO_VALUE : `${withUnit("temperature", s.tempHigh)} / ${withUnit("temperature", s.tempLow)}`;
  const feelsLike = s.feelsHigh === null ? NO_VALUE : `${withUnit("apparentTemperature", s.feelsHigh)} / ${withUnit("apparentTemperature", s.feelsLow)}`;
  return {
    items: [
      { label: dayLabels.rain, value: withUnit("precipitationAmount", s.rainTotal) },
      { label: dayLabels.highLow, value: highLow },
      { label: dayLabels.feelsLike, value: feelsLike },
      { label: dayLabels.sun, value: s.sunrise === null && s.sunset === null ? NO_VALUE
        : `${s.sunrise === null ? NO_VALUE : formatTime(s.sunrise, "clock")} / ${s.sunset === null ? NO_VALUE : formatTime(s.sunset, "clock")}` },
      { label: dayLabels.sky, value: s.sky === null ? NO_VALUE : skyWords[s.sky] },
      { label: dayLabels.wind, value: formatRange("wind", s.windMin, s.windMax) },
      { label: dayLabels.gusts, value: s.gustMax === null ? NO_VALUE : upTo(withUnit("windGust", s.gustMax)) },
      { label: dayLabels.humidity, value: formatRange("humidity", s.humidityMin, s.humidityMax) },
    ],
    status: rangeStatus(set, "openMeteo", Object.values(s).some((v) => v !== null), nowMinute),
  };
});

export function selectDaySummary(state: AppState, set: ForecastSet, now: Instant): DaySummaryVM {
  const { start, end } = selectTimeRange(state);
  return daySummary(set, start, end, toMinute(now));
}

/** One icon per sky condition, so Clear never shows a cloud. */
const SkyIcons = {
  clear: "sun", partlyCloudy: "sun", cloudy: "cloud", fog: "cloud",
  drizzle: "rain", rain: "rain", showers: "rain", snow: "rain", thunder: "rain",
} as const satisfies Record<Exclude<Sky, "unknown">, IconId>;

/** The line under a chart; none for tide, or when the day has no data for it. */
function chartSummary(id: ChartId, s: DayStats): string | undefined {
  switch (id) {
    case "tide": return undefined;
    case "humidity":
      return s.humidityMax === null ? undefined : chartSummaries.humidity(formatRange("humidity", s.humidityMin, s.humidityMax));
    case "temperature":
      return s.tempHigh === null ? undefined : chartSummaries.temperature(withUnit("temperature", s.tempHigh), withUnit("temperature", s.tempLow));
    case "precipitation":
      return s.rainTotal === null ? undefined : chartSummaries.precipitation(
        withUnit("precipitationAmount", s.rainTotal),
        s.rainChanceMax === null ? undefined : withUnit("precipitationChance", s.rainChanceMax),
      );
    case "wind":
      return s.windMax === null ? undefined : chartSummaries.wind(
        formatRange("wind", s.windMin, s.windMax),
        s.gustMax === null ? undefined : withUnit("windGust", s.gustMax),
      );
  }
}

/** Chart points, with a null wherever readings are too far apart, so no line crosses the gap. */
function gapped(readings: readonly NumberForecast[]): [Instant, number | null][] {
  return readings.flatMap((f, i) => {
    const prev = readings[i - 1];
    const point: [Instant, number | null] = [f.time, f.value];
    return prev && f.time - prev.time > MAX_GAP ? [[asInstant((prev.time + f.time) / 2), null], point] : [point];
  });
}

/** Stepping by the hour, not by three, keeps ticks on the wall clock across DST changes. */
function ticksIn({ start, end }: TimeRange): { t: Instant; label: string }[] {
  const ticks: { t: Instant; label: string }[] = [];
  for (let t = start; t < end; t = asInstant(t + 60 * MINUTE)) {
    if (hourOf(t) % TICK_HOURS === 0) ticks.push({ t, label: formatTime(t, "tick") });
  }
  return ticks;
}

/** The fixed range, widened only where the data goes past it (design system §6). */
function widen([low, high]: readonly [number, number], values: readonly number[]): [number, number] {
  return [Math.min(low, ...values), Math.max(high, ...values)];
}

/** A range fitted to the data, for charts whose day-to-day variance is small (temperature, rain). */
export function fitRange(values: readonly number[], fit: NonNullable<ChartDef["fit"]>): [number, number] {
  const snap = (v: number) => Math.round(v * 1e6) / 1e6; // keep 0.05 steps free of float noise
  // A floor anchors the axis (rain bars always start at 0); otherwise the range is padded both ways.
  let low = fit.floor ?? Math.floor((Math.min(...values) - fit.pad) / fit.step) * fit.step;
  let high = Math.ceil((Math.max(...values) + fit.pad) / fit.step) * fit.step;
  if (high - low < fit.minSpan) {
    const grow = fit.minSpan - (high - low);
    const down = fit.floor === undefined ? grow / 2 : 0;
    low = Math.floor((low - down) / fit.step) * fit.step;
    high = Math.ceil((high + grow - down) / fit.step) * fit.step;
  }
  return [snap(low), snap(high)];
}

function buildChart(id: ChartId, set: ForecastSet, start: Instant, end: Instant, nowMinute: Instant): ChartVM {
  const def: ChartDef = Charts[id];
  const timeRange = { start, end };
  const main = def.series[0]!.type;
  const source = ForecastTypes[main].source;

  const series = def.series.map(({ type, style, color }) => {
    // One reading past the end, so lines reach the right edge.
    const after = numbersIn(set, type, { start: end, end: asInstant(Number.MAX_SAFE_INTEGER) })[0];
    const closing = after && after.time - end <= MAX_STEP ? [after] : [];
    return { type, style, color, points: gapped([...numbersIn(set, type, timeRange), ...closing]) };
  });

  const marks = (def.marks ?? [])
    .flatMap((type) => numbersIn(set, type, timeRange))
    .flatMap((f) => {
      if (f.value === null) return [];
      const name = f.type === "highTide" ? tideWords.highTide : tideWords.lowTide;
      return [{ t: f.time, value: f.value, label: `${name} · ${formatTime(f.time, "clock")} · ${withUnit(f.type, f.value)}` }];
    })
    .sort((a, b) => a.t - b.t);

  let arrows: { t: Instant; rotateDeg: number }[] | undefined;
  if (def.arrows) {
    arrows = [];
    for (let t = start; t < end; t = asInstant(t + ARROW_EVERY)) {
      const degrees = valueAt(set, def.arrows, t);
      if (degrees !== null) arrows.push({ t, rotateDeg: downwind(degrees) });
    }
  }

  const values = [...series.flatMap((s) => s.points.map((p) => p[1])), ...marks.map((m) => m.value)]
    .filter((v): v is number => v !== null);
  const [low, high] = def.fit && values.length ? fitRange(values, def.fit) : widen(def.yRange, values);

  const summary = chartSummary(id, dayStats(set, start, end));

  return {
    id, timeRange, series, marks,
    ...(summary !== undefined && { summary }),
    ticks: ticksIn(timeRange),
    title: `${chartTitles[id]} · ${unitSymbol(main)}`,
    ...(arrows && { arrows }),
    night: def.night ? nightSpans(set, timeRange) : [],
    yRange: [low, high],
    ...(nowMinute >= start && nowMinute < end && { now: nowMinute }),
    status: rangeStatus(set, source, numbersIn(set, main, timeRange).some((f) => f.value !== null), nowMinute),
    sourceUrl: Sources[source].url,
  };
}

// One cache per chart: a shared one would miss every time the charts are drawn in turn.
const charts: Record<ChartId, typeof buildChart> = {
  tide: lastCall(buildChart),
  wind: lastCall(buildChart),
  temperature: lastCall(buildChart),
  humidity: lastCall(buildChart),
  precipitation: lastCall(buildChart),
};

/** Independent of the cursor, so a drag never rebuilds a chart. */
export function selectChart(id: ChartId, state: AppState, set: ForecastSet, now: Instant): ChartVM {
  const { start, end } = selectTimeRange(state);
  return charts[id](id, set, start, end, toMinute(now));
}

const tideTable = lastCall((set: ForecastSet, start: Instant, end: Instant, nowMinute: Instant): TableVM => {
  const readings = (["highTide", "lowTide"] as const).flatMap((type) => numbersIn(set, type, { start, end }));
  const rows = readings
    .map((f) => ({ f, name: f.type === "highTide" ? tideWords.highTide : tideWords.lowTide }))
    .sort((a, b) => a.f.time - b.f.time)
    .map(({ f, name }) => [name, formatTime(f.time, "clock"), withUnit(f.type, f.value)]);
  return { columns: [...tideColumns], rows, status: rangeStatus(set, ForecastTypes.highTide.source, readings.some((f) => f.value !== null), nowMinute) };
});

export function selectTideTable(state: AppState, set: ForecastSet, now: Instant): TableVM {
  const { start, end } = selectTimeRange(state);
  return tideTable(set, start, end, toMinute(now));
}

const sources = lastCall((set: ForecastSet, nowMinute: Instant): SourceVM[] =>
  (Object.keys(Sources) as SourceId[]).map((id) => ({ id, ...Sources[id], status: statusOf(set, id, nowMinute) })),
);

export const selectSources = (set: ForecastSet, now: Instant): SourceVM[] => sources(set, toMinute(now));

/** Wall-clock hours the day table's rows start at; the last one closes the last row. */
const ROW_HOURS = [4, 7, 10, 13, 16, 19, 21];

/** Stepping by the hour keeps the rows on the wall clock across DST changes, as the chart ticks are. */
function rowWindows(day: DayKey): TimeRange[] {
  const { start, end } = dayRange(day, 1);
  const edges: Instant[] = [];
  for (let t = start; t < end; t = asInstant(t + 60 * MINUTE)) if (ROW_HOURS.includes(hourOf(t))) edges.push(t);
  return edges.slice(1).map((to, i) => ({ start: edges[i]!, end: to }));
}

function dayRow(set: ForecastSet, window: TimeRange, nowMinute: Instant): DayTableRowVM {
  const { start, end } = window;
  // Not the memoised day stats: six windows would evict the day's on every call.
  const stats = statsIn(set, start, end);
  const trend = trendAt(set, "tide", start);
  const extreme = (["highTide", "lowTide"] as const)
    .flatMap((type) => numbersIn(set, type, window))
    .filter((f) => f.value !== null)
    .sort((a, b) => a.time - b.time)[0];
  const direction = valueAt(set, "windDirection", start);
  const speed = valueAt(set, "wind", start);
  const sky = categoryAt(set, "sky", start) as Sky | null;
  // A total that rounds to zero is not rain worth a line.
  const wet = stats.rainTotal !== null && Number(formatNumber("precipitationAmount", stats.rainTotal)) > 0;
  const chance = stats.rainChanceMax === null ? "" : ` · ${withUnit("precipitationChance", stats.rainChanceMax)}`;
  return {
    time: formatTime(start, "tick"),
    tide: withUnit("tide", valueAt(set, "tide", start)),
    ...(trend && { trend }),
    trendWord: trend ? trendWords[trend] : "",
    extreme: extreme
      ? `${extreme.type === "highTide" ? tideWords.highTide : tideWords.lowTide} ${formatTime(extreme.time, "clock")} · ${withUnit(extreme.type, extreme.value)}`
      : "",
    wind: withUnit("wind", speed),
    ...(direction !== null && { rotateDeg: downwind(direction) }),
    windFrom: direction === null ? "" : windFrom(compassName(Math.round(direction))),
    gust: maxGust(formatNumber("windGust", stats.gustMax)),
    temp: withUnit("temperature", valueAt(set, "temperature", start)),
    sky: sky === null ? NO_VALUE : skyWords[sky],
    skyIcon: sky === null || sky === "unknown" ? null : SkyIcons[sky],
    rain: wet ? `${withUnit("precipitationAmount", stats.rainTotal)}${chance}` : "",
    current: nowMinute >= start && nowMinute < end,
  };
}

const dayTable = lastCall((set: ForecastSet, day: DayKey, nowMinute: Instant): DayTableVM => {
  const rows = rowWindows(day).map((window) => dayRow(set, window, nowMinute));
  const source = set.status.openMeteo;
  const fetchedAt = "fetchedAt" in source ? source.fetchedAt : undefined;
  const times = fetchedAt === undefined ? undefined : {
    updated: formatWhen(fetchedAt, nowMinute),
    refresh: formatWhen(asInstant(fetchedAt + FRESH_MS), nowMinute),
  };
  const hasData = rows.some((r) => [r.wind, r.temp, r.sky].some((value) => value !== NO_VALUE));
  return {
    title: dayTableTitle,
    columns: dayTableColumns,
    rows,
    updated: updateLine(times),
    status: rangeStatus(set, "openMeteo", hasData, nowMinute),
  };
});

/** The first selected day in 3-hour rows. */
export const selectDayTable = (state: AppState, set: ForecastSet, now: Instant): DayTableVM =>
  dayTable(set, state.selection.startDay, toMinute(now));
