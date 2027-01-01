# System design

How BIAC Water turns two public APIs into the page: the time model, the data model, the
data service and the view-model layer. What to build and why: [PRD](../prd.md). Status and
decisions: [PLAN](../PLAN.md). Colours, type and spacing: [design system](design-system.md).

**TL;DR** — Every time is an epoch-ms `Instant`; Pacific time appears only when formatting.
What the user picks (a start day and a length) becomes one explicit `TimeRange` in one function,
`dayRange`, and that `timeRange` is passed unchanged to the service, the tide files, the charts and
the cursor.
Each thing we show is a **forecast type**, described once (unit, decimals, source, how to fill
minutes between readings). Each value is a **`Forecast`** `{type, time, value, unit, source}`.
Providers turn raw API JSON into `Forecast` lists; the `WeatherService` merges them into one
immutable `ForecastSet`; pure selectors turn `(AppState, ForecastSet)` into display-ready view
models; views only render view models. Trend, next tide and the value at any minute are calculated.

**Terms**

| Term | Meaning |
|---|---|
| Instant | A point in time: milliseconds since 1970-01-01 UTC (a JS `number`) |
| DayKey | A Pacific calendar day, `"YYYY-MM-DD"` |
| Selection | What the user picked: `{startDay, days}` |
| TimeRange | `{start, end}` instants, end exclusive; every query carries one |
| Forecast type | One thing we show (`wind`, `tide`, `sky` …), described once in `ForecastTypes` |
| Forecast | One value of a forecast type at one time |
| Provider | Adapter that fetches one source and returns `Forecast` lists |
| View model (VM) | Plain object holding display-ready strings and coordinates |

---

## 1. Layers and dependency rule

```mermaid
flowchart LR
  subgraph Build["Build (11ty, Node)"]
    NTP[NoaaTideProvider] --> TF[/data/tide/DAY.json/]
  end
  subgraph Browser
    OMP[OpenMeteoProvider] --> WS[WeatherService]
    TFP[TideFileProvider] --> WS
    C[(localStorage cache)] <--> WS
    WS -- ForecastSet --> SEL[Selectors]
    ST[Store: AppState] --> SEL
    SEL -- view models --> V[Views]
    V -- actions --> ST
  end
  TF --> TFP
```

| Layer | Folder | May import | Knows about |
|---|---|---|---|
| Model | `src/app/model/` | nothing | time, types, forecast types, lookups (`valueAt` …), presentation registries |
| Service | `src/app/service/` | model | HTTP, JSON shapes of each API, cache |
| View model | `src/app/viewmodel/` | model | state, formatting, copy; **not** HTTP or DOM |
| View | `src/app/view/` + `src/_includes/components/` | viewmodel | DOM, uPlot, events |
| Composition root | `src/app/app.ts` | all | wiring only, no logic |

`test/layers.test.ts` parses the `import` lines and fails when a file crosses this table. The
build (`src/_data/tides.ts`) imports `service/providers/noaa-tide.ts`; `parseNoaa` runs only at
build, and the browser reads the finished day files.

### 1.1 Language and typing

- **TypeScript, `strict`**, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and
  `erasableSyntaxOnly` (no `enum` keyword, no namespaces).
- **Browser:** `esbuild` bundles `app.ts` into one minified `app.js` at build time (an
  `eleventy.before` hook). One file instead of ~20 modules avoids a chain of requests.
- **Tests and build scripts:** Node 24 runs `.ts` directly (checked: type stripping works, the
  `enum` keyword is rejected). No compile step for tests.
- **Gate:** `tsc --noEmit` in `gate:fast` and `gate`. Dev dependencies added: `typescript`, `esbuild`.
- **Untyped edges:** API JSON enters as `unknown`. Each API parser (`parseOpenMeteo`, `parseNoaa`)
  checks every field it reads and throws a `parse` error otherwise; `readTideFile` checks only `v`. No validation library until a second source needs it.

---

## 2. Time model

### 2.1 Three representations, each with one job

| Type | Example | Used for | Never used for |
|---|---|---|---|
| `Instant` (number) | `1798758900000` | storing, comparing, arithmetic, grids | display |
| `DayKey` (string) | `"2026-12-31"` | date picker, tide file names, "which day" | arithmetic within a day |
| Display string | `"3:15 PM"`, `"Thu, Dec 31"` | view models only | anything else |

Why not a local-time string like `"2026-12-31T15:15"`: on the fall-back day 1:15 AM happens twice,
so the string is ambiguous, and adding 15 minutes to a string needs a parser. Why not `Date`
methods such as `getHours()`: they use the *viewer's* time zone, but the page is always Pacific.

### 2.2 Getting instants from the sources

| Source | Request | Raw time | To `Instant` |
|---|---|---|---|
| Open-Meteo | `timeformat=unixtime&timezone=America/Los_Angeles` | seconds, e.g. `1798704000` | `× 1000` |
| NOAA | `time_zone=gmt` | `"2026-12-31 08:00"` (UTC) | `Date.UTC(...)` |

Checked 2026-12-31: Open-Meteo's first `minutely_15` slot is `1798704000`, which is
2026-12-31 00:00 PST (08:00 UTC), and `timezone` aligns days to Pacific midnight.

### 2.3 `model/time.ts` — the only file that knows about Pacific time

Five public functions. There are no "steps": `valueAt` answers for any instant, and how often
readings come belongs to each forecast type, not to time.

```ts
export const TZ = "America/Los_Angeles";
export const MINUTE = 60_000;

dayRange(startDay: DayKey, days: number): TimeRange   // the user's pick → {start, end}; the ONLY place days become instants
dayKeyOf(t: Instant): DayKey                           // which Pacific day an instant falls on
onDay(t: Instant, day: DayKey): Instant                // same wall-clock time on another day (4:12 PM stays 4:12 PM)
toMinute(t: Instant): Instant                          // round down to a whole minute
formatTime(t: Instant, style: TimeStyle): string       // the only formatter

// private: at(day, hour, minute) — Pacific wall clock → instant. dayRange is
// { start: at(startDay, 0), end: at(startDay, 24 × days) }; "hour 24 × n" rolls over to
// the right midnight, checked with node on 1-, 3-, 14- and 16-day ranges across both DST changes.
```

`TimeStyle` is an `as const` enum: `clock` → "4:12 PM" · `day` → "Thu, Dec 31" ·
`full` → "Wed, Dec 30 · 4:12 PM" · `tick` → "12a", "3p" (chart axes).

| Use | With `time.ts` |
|---|---|
| Default view on load | `dayRange(dayKeyOf(now), 1)` |
| How far ahead data exists | `available = dayRange(dayKeyOf(now), 16)`, the same span as Open-Meteo's `forecast_days=16` (384 h) |
| Cursor moves by the minute | `moveCursor(s, toMinute(t))`, clamped to `timeRange` |
| Range input (keyboard, screen reader) | `min = timeRange.start`, `max = timeRange.end − MINUTE`, `step = MINUTE`, `aria-valuetext = formatTime(cursor, "full")` |
| Chart x position | `(t − timeRange.start) / (timeRange.end − timeRange.start)` |
| Chart ticks (12a 3a 6a …) | step through `timeRange` an hour at a time and keep the instants whose Pacific hour is a multiple of 3, labelled `formatTime(t, "tick")` (adding 3 h from `start` mislabels DST days) |
| Previous / next day buttons | `dayKeyOf(timeRange.start − MINUTE)` / `dayKeyOf(timeRange.end)` |
| Date picker limits | `dayKeyOf(available.start)` … `dayKeyOf(available.end − MINUTE)` |
| Tide files for a range | walk `dayRange(day, 1)` from `timeRange.start` until `timeRange.end` |
| Change date, keep the time | `onDay(cursor, newDay)` |

### 2.4 Daylight-saving time: the whole story

| Day | Length | What `time.ts` does |
|---|---|---|
| normal | 24 h | — |
| 2027-03-14 (spring forward) | 23 h | `onDay` onto 2:30 AM gives 3:30 AM (2:00–2:59 doesn't exist) |
| 2027-11-07 (fall back) | 25 h | `onDay` onto 1:30 AM gives the first 1:30 (PDT); `formatTime` adds "PDT"/"PST" when `t ± 1 h` shows the same clock time |

The private `at` finds Pacific's UTC offset with `Intl.DateTimeFormat`: try the
offsets of the day before and after, take the earlier match, else the offset before the change.
The reviewer checked this with `node` over every 15 minutes of 2027 with no failures. Because
`dayRange` measures real instants, charts, the range input and `valueAt` never need to know a
day's length.

### 2.5 Day edges

- A day's data must reach its end: each tide file also carries the next day's 00:00 sample, so
  `valueAt` works at 11:59 PM.
- NOAA is queried in GMT wide enough to cover whole Pacific days; Open-Meteo gets
  `timezone=America/Los_Angeles`. After Open-Meteo's last hourly sample on day +15, values show "—".

### 2.6 End to end: page opened Thu Dec 31 at 3:15 PM

| # | Human action / event | Call | Value |
|---|---|---|---|
| 1 | Opens the page | `now = Date.now()` | 3:15:42 PM |
| 2 | (default pick) | `selection = {startDay: dayKeyOf(now), days: 1}` | `{"2026-12-31", 1}` |
| 3 | | `timeRange = dayRange("2026-12-31", 1)` | Dec 31 00:00 → Jan 1 00:00 (24 h) |
| 4 | | `cursor = toMinute(now)`, `followNow = true` | 3:15 PM |
| 5 | | `available = dayRange("2026-12-31", 16)` | Dec 31 00:00 → Jan 16 00:00 (384 h) |
| 6 | Page asks for data | `weather.load(timeRange, onUpdate)` | |
| 6a | ↳ weather | `OpenMeteoProvider`: one request for all 16 days, cached | 16 days in memory |
| 6b | ↳ tide | `TideFileProvider`: the files for the days in `timeRange` | `/data/tide/2026-12-31.json` |
| 7 | Numbers appear | `selectHeroMetrics(state, set)` at `cursor` | tide, wind, gusts, direction … |
| 8 | Graphs appear | `selectChart(id, state, set)`: x from `timeRange.start` to `timeRange.end` | |
| 9 | Drags to 4:12 PM | `moveCursor(s, t)`: whole minute, clamped to `timeRange` | readout updates; no data calls |
| 10 | Picks Jan 3 | `pickDate(s, "2027-01-03", now)` → `timeRange = dayRange("2027-01-03", 1)` → `weather.load(timeRange, onUpdate)` | weather from memory; fetches `2027-01-03.json` |
| 11 | Picks a 3-day view (Later) | `pickLength(s, 3, now)` → Jan 3 00:00 → Jan 6 00:00 | fetches the Jan 4 and 5 files |
| 12 | Custom start/end (Later) | the user's two instants are the `TimeRange`; `dayRange` is skipped | |

---

## 3. Data model

One **forecast type** per thing we show, described once. One **`Forecast`** per value at a time.
Everything else (trend, next tide, value at 4:12 PM, status) is calculated, not stored.

### 3.1 The forecast types (`model/forecast-types.ts`)

| Type | Kind | Unit | Decimals | Between readings | Source | Readings |
|---|---|---|---|---|---|---|
| `wind` | number | knots | 0 | `line` | openMeteo | every 15 min |
| `windGust` | number | knots | 0 | `line` | openMeteo | every 15 min |
| `windDirection` | number (shown as compass, arrow points downwind) | degrees | 0 | `shortestTurn` | openMeteo | every 15 min |
| `tide` | number | feet (MLLW) | 1 | `line` | noaa | every 15 min |
| `highTide` | number | feet | 1 | `none` | noaa | ~2 a day, NOAA's published times |
| `lowTide` | number | feet | 1 | `none` | noaa | ~2 a day, NOAA's published times |
| `temperature` | number | fahrenheit | 0 | `line` | openMeteo | hourly |
| `precipitationChance` | number | percent | 0 | `hourEnding` | openMeteo | hourly |
| `precipitationAmount` | number | inches | 2 | `hourEnding` | openMeteo | hourly |
| `sky` | category (`Sky`) | — | — | `hourEnding` | openMeteo | hourly |
| `daylight` | category (`Daylight`) | — | — | `hold` | openMeteo | 2 a day: `day` at sunrise, `night` at sunset |

```ts
export const ForecastTypes = {
  wind:                { kind: "number",   unit: "knots",      decimals: 0, between: "line",         source: "openMeteo" },
  windGust:            { kind: "number",   unit: "knots",      decimals: 0, between: "line",         source: "openMeteo" },
  windDirection:       { kind: "number",   unit: "degrees",    decimals: 0, between: "shortestTurn", source: "openMeteo", show: "compass" },
  tide:                { kind: "number",   unit: "feet",       decimals: 1, between: "line",         source: "noaa", datum: "MLLW" },
  highTide:            { kind: "number",   unit: "feet",       decimals: 1, between: "none",         source: "noaa" },
  lowTide:             { kind: "number",   unit: "feet",       decimals: 1, between: "none",         source: "noaa" },
  temperature:         { kind: "number",   unit: "fahrenheit", decimals: 0, between: "line",         source: "openMeteo" },
  apparentTemperature: { kind: "number",   unit: "fahrenheit", decimals: 0, between: "line",         source: "openMeteo" },  // hourly apparent_temperature; day summary "Feels like"
  humidity:            { kind: "number",   unit: "percent",    decimals: 0, between: "line",         source: "openMeteo" },  // hourly relative_humidity_2m; chart + day summary
  precipitationChance: { kind: "number",   unit: "percent",    decimals: 0, between: "hourEnding",   source: "openMeteo" },
  precipitationAmount: { kind: "number",   unit: "inches",     decimals: 2, between: "hourEnding",   source: "openMeteo" },
  sky:                 { kind: "category", values: "Sky",      between: "hourEnding",                source: "openMeteo" },
  daylight:            { kind: "category", values: "Daylight", between: "hold",                      source: "openMeteo" },
} as const satisfies Record<string, ForecastTypeDef>;

export type ForecastTypeId = keyof typeof ForecastTypes;
export type NumberTypeId   = { [K in ForecastTypeId]: (typeof ForecastTypes)[K]["kind"] extends "number" ? K : never }[ForecastTypeId];
export type CategoryTypeId = Exclude<ForecastTypeId, NumberTypeId>;
```

Labels and descriptions are not in the registry: `copy.ts` holds them as
`Record<ForecastTypeId, {label, description}>`, so a new type without wording fails to compile.

### 3.2 Enums: small lookup tables the types point to (`model/enums.ts`)

Each is an `as const` object with its type derived from it; adding an entry is the only step.

| Enum | Values | Holds |
|---|---|---|
| `Units` | knots, feet, fahrenheit, celsius, inches, percent, degrees | symbol ("kt", "ft", "°F" …) |
| `Sources` | noaa, openMeteo | name, home URL, compare URL (freetides / Windfinder) |
| `Sky` | clear, partlyCloudy, cloudy, fog, drizzle, rain, showers, snow, thunder, unknown | which weather codes map to it (the provider's lookup); `unknown` catches codes not listed |
| `Daylight` | day, night | — |
| `Between` | line, shortestTurn, hourEnding, hold, none | the rule for minutes between readings (§3.4) |
| `Trend` | rising, falling, steady | — (calculated, §3.4) |
| `LoadState` | loading, fresh, stale, error | — |
| `LoadError` | timeout, http, parse, offline | — |
| `Icons` | one per hero metric (wave, wind, gust, arrow, thermometer, drop, rain, cloud, sun) | SVG symbol id; `IconId = keyof typeof Icons` |
| `ChartColors` | tide, wind, gust, temp, precip | CSS variable name (`--c-tide` …); `ColorToken = keyof typeof ChartColors` |

```ts
// the pattern, used for every enum
export const Trend = { rising: "rising", falling: "falling", steady: "steady" } as const;
export type Trend = (typeof Trend)[keyof typeof Trend];

export const Units = {
  knots: { symbol: "kt" }, feet: { symbol: "ft" }, fahrenheit: { symbol: "°F" }, celsius: { symbol: "°C" },
  inches: { symbol: "in" }, percent: { symbol: "%" }, degrees: { symbol: "°" },
} as const satisfies Record<string, { symbol: string }>;
export type UnitId = keyof typeof Units;
```

Where the compiler forces completeness (checked with strict TypeScript 7.1 on a draft of this
registry: each case below fails to compile):
- a forecast type whose `unit` or `source` isn't in `Units` / `Sources`;
- a provider's field map missing one of its types, or listing another provider's type:
  `Record<TypesFrom<"openMeteo">, string>`, where `TypesFrom<S>` picks the types whose `source` is `S`;
- `copy.ts` missing the wording for a type, a `Sky` / `Daylight` value, a `Trend` or a `LoadState`;
- a chart or hero metric naming a type that doesn't exist;
- a `switch` over an enum that misses a case (`assertNever`).

### 3.3 Types (`model/types.ts`)

```ts
declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };
export type Instant = Brand<number, "Instant">;   // epoch ms; only from time.ts and the providers' parse
export type DayKey  = Brand<string, "DayKey">;    // "YYYY-MM-DD", Pacific; only from dayKeyOf or a validated date-picker value
export interface TimeRange { readonly start: Instant; readonly end: Instant; }   // end exclusive
export interface Selection { readonly startDay: DayKey; readonly days: number; }

export interface NumberForecast {
  readonly type: NumberTypeId;
  readonly time: Instant;
  readonly value: number | null;        // null = missing reading
  readonly unit: UnitId;                // as stored; display conversion (°C later) happens only in format.ts
  readonly source: SourceId;
}
export interface CategoryForecast {
  readonly type: CategoryTypeId;
  readonly time: Instant;
  readonly value: Sky | Daylight | null; // no unit
  readonly source: SourceId;
}
export type Forecast = NumberForecast | CategoryForecast;

export type SourceStatus =
  | { readonly state: "loading" }
  | { readonly state: "fresh" | "stale"; readonly fetchedAt: Instant }
  | { readonly state: "error"; readonly error: LoadError; readonly fetchedAt?: Instant };

export interface ForecastSet {                     // immutable; the service replaces it, never edits it
  readonly forecasts: Partial<Record<ForecastTypeId, readonly Forecast[]>>;   // each list sorted by time
  readonly status: Readonly<Record<SourceId, SourceStatus>>;
}
```

About 7,800 `Forecast` objects for 16 days (3 × 1,536 wind, 4 × 384 hourly, 32 daylight, ~100 tide
per loaded day). That
is small, so plain sorted lists win over anything cleverer.

### 3.4 Calculated, never stored (`model/lookup.ts`)

```ts
valueAt(set, type: NumberTypeId, t): number | null          // applies the type's Between rule
categoryAt(set, type: CategoryTypeId, t): Sky | Daylight | null
trendAt(set, type: NumberTypeId, t): Trend | null            // compares t with t + 10 min; |Δ| < 1/2 of the last decimal → steady
nextOf(set, types: readonly NumberTypeId[], t): NumberForecast | null   // "next high or low" = nextOf(set, ["highTide", "lowTide"], t)
forecastsIn(set, type, timeRange): readonly Forecast[]           // for charts and tables
```

`Between` rules (find the readings either side of `t` by binary search):

| Rule | Value at `t` | Used by |
|---|---|---|
| `line` | straight line between the readings before and after | wind, gust, tide, temperature |
| `shortestTurn` | as `line`, the shorter way round the compass (350° → 10° passes 0°) | windDirection |
| `hourEnding` | the first reading at or after `t` (Open-Meteo's 4 PM value covers 3:00–4:00; at exactly 4:00 it is the 4 PM value). Chart bars span the hour before each reading | precipitation chance and amount, sky |
| `hold` | the last reading at or before `t` (needs only that one). Before the first reading, `daylight` takes the opposite of its first value (night before the first sunrise) | daylight |
| `none` | only exact readings; never filled in | highTide, lowTide |

For `line`, `shortestTurn` and `hourEnding`, no reading on a needed side, a `null` one, or neighbours more than
`MAX_GAP` (2 h) apart gives `null`, shown as "—". Open-Meteo's docs (checked
2026-12-31): precipitation and its probability are "preceding hour"; `weather_code` is the preceding
hour for rain codes and instant for cloud and fog, so `hourEnding` can show fog up to an hour late.
`wind_gusts_10m` is the preceding 15-minute maximum.

Worked example, cursor at **3:15 PM, 2026-12-31**:

| Type | Readings either side | Value |
|---|---|---|
| `wind` | 3:15 PM (exact) | that reading |
| `temperature` | 3 PM and 4 PM | 75 % of 3 PM + 25 % of 4 PM |
| `precipitationAmount` | the 4 PM reading | the 3–4 PM total |
| `daylight` | last reading at or before: `day` at 7:23 AM | `day` |
| `tide` + trend | 3:15 PM, then 3:25 PM higher | rising |
| next high/low | first `highTide`/`lowTide` after 3:15 PM | high, 7:04 PM, 5.8 ft |

### 3.5 Files and cache entries (the contracts between lanes)

`/data/tide/2026-12-31.json` (example abridged), written at build time and read by `TideFileProvider`. It already holds
finished `Forecast` objects, so the browser only runs `JSON.parse` and checks `v`; no conversion.
(Measured: 736 B gzipped per day, vs 584 B for compact `[time, feet]` pairs, about 150 B more.)

```json
{
  "v": 1,
  "day": "2026-12-31",
  "forecasts": [
    { "type": "tide",     "time": 1798704000000, "value": 5.12, "unit": "feet", "source": "noaa" },
    "… tide every 15 min through the next day's 00:00 …",
    { "type": "highTide", "time": 1798727280000, "value": 8.06, "unit": "feet", "source": "noaa" },
    { "type": "lowTide",  "time": 1798751580000, "value": 1.31, "unit": "feet", "source": "noaa" },
    { "type": "highTide", "time": 1798772640000, "value": 5.84, "unit": "feet", "source": "noaa" }
  ]
}
```

`localStorage["biacwater:v1:openMeteo"]` holds `{ "v": 1, "fetchedAt": …, "forecasts": Forecast[] }`.
Under 30 min old → `fresh`; 30 min – 24 h → `stale`; older or unreadable → ignored. Bumping `v`
retires old entries.

---

## 4. Data service

### 4.1 Provider interface

```ts
interface Provider {
  source: SourceId;
  load(timeRange: TimeRange, signal: AbortSignal): Promise<readonly Forecast[]>;   // signal: lets the service cancel (5 s timeout)
}
```

Each provider is a thin `load` (builds the URL, calls `fetch`) plus a pure `parse(raw) → Forecast[]`
that tests run on saved fixtures. Its field map also builds the request, so adding a type to the
map is what makes it fetched:

```ts
const fields = {
  wind:                { group: "minutely_15", fields: ["wind_speed_10m"] },
  windGust:            { group: "minutely_15", fields: ["wind_gusts_10m"] },
  windDirection:       { group: "minutely_15", fields: ["wind_direction_10m"] },
  temperature:         { group: "hourly",      fields: ["temperature_2m"] },
  precipitationChance: { group: "hourly",      fields: ["precipitation_probability"] },
  precipitationAmount: { group: "hourly",      fields: ["precipitation"] },
  sky:                 { group: "hourly",      fields: ["weather_code"] },
  daylight:            { group: "daily",       fields: ["sunrise", "sunset"] },
} as const satisfies Record<TypesFrom<"openMeteo">, { group: "minutely_15" | "hourly" | "daily"; fields: readonly string[] }>;
```

| Provider | Runs | Fetches | Turns the answer into |
|---|---|---|---|
| `OpenMeteoProvider` | browser | all 16 days in one request, whatever `timeRange` asks | wind, gusts and direction every 15 min; temperature, precipitation and sky every hour; sunrise and sunset each day |
| `TideFileProvider` | browser | the day files inside `timeRange` plus the next day (so "next high/low" and trend work late in the day), in parallel, from this site | nothing to convert: the files already hold `Forecast` objects (`readTideFile` only checks the version) |
| `NoaaTideProvider` | build | 13 months from NOAA | `parseNoaa` → `Forecast` objects (tide every 15 min, NOAA's high and low times), written into the day files (§3.5) |

**The Open-Meteo request, explained.** The exact URL, built from the provider's field map:

```text
https://api.open-meteo.com/v1/forecast?latitude=37.5068&longitude=-122.2119&forecast_days=16
  &minutely_15=wind_speed_10m,wind_gusts_10m,wind_direction_10m
  &hourly=temperature_2m,precipitation_probability,precipitation,weather_code
  &daily=sunrise,sunset
  &timeformat=unixtime&timezone=America/Los_Angeles
  &wind_speed_unit=kn&temperature_unit=fahrenheit&precipitation_unit=inch
```

| Setting | Means |
|---|---|
| `forecast_days=16` | today plus 15 days, Open-Meteo's maximum |
| `minutely_15=…` | these values every 15 minutes (wind) |
| `hourly=…` | these values every hour (temperature, precipitation, weather code) |
| `daily=sunrise,sunset` | one sunrise and one sunset time per day |
| `timeformat=unixtime` | times as plain timestamps (seconds since 1970), matching how we store time; no text to parse |
| `timezone=America/Los_Angeles` | days start at Pacific midnight, so 16 days don't break at UTC midnight (4 PM here) |
| `wind_speed_unit=kn` etc. | knots, °F and inches, so nothing needs converting |

**How `parse` translates the answer:** each value becomes a `Forecast` of the matching type; timestamps
× 1000 become `Instant`s; each sunrise becomes `{type: "daylight", value: "day"}` and each sunset
`{type: "daylight", value: "night"}`; each weather code becomes a `Sky` value (45 → `fog`, unlisted
→ `unknown`).

**The NOAA request (build only):** `station=9414523`, `product=predictions`, `datum=MLLW` (heights
above the standard tide-table zero), `time_zone=gmt` (UTC, converted to `Instant`s),
`interval=15` for the curve and `interval=hilo` for NOAA's published high and low times.

### 4.2 `WeatherService`

```ts
createWeatherService({ providers, cache, fetch, now, timeoutMs = 5000 }): {
  load(timeRange: TimeRange, onUpdate: (set: ForecastSet) => void): Promise<ForecastSet>;
      // call on every change of the viewed time range: providers whose data already covers it return at once
  prefetch(timeRange: TimeRange): void;   // idle time: pass the 16-day window to fetch the other tide files
}
```

**Coverage.** The service remembers what it has loaded: for Open-Meteo, one fetch covers all 16
days; for tides, the set of days already loaded. A provider whose data covers the request is not
called again (until Open-Meteo's data turns stale).

What `load` does:
1. Work out which providers still need to fetch for `timeRange`. Only those are marked `loading`;
   covered data stays on screen, so changing the date doesn't flash placeholders.
2. For each provider that needs to fetch, in parallel:
   - **Cache:** `fresh` → merge and emit, no fetch. `stale` → merge and emit, then fetch.
   - **Fetch:** parse, write to the cache, merge and emit `fresh`.
   - **Timeout or failure:** keep stale data with state `stale` if there is any; otherwise `error`.
3. Resolve once every provider has settled.

**Merging:** per forecast type, add the new forecasts to the list, drop duplicates of the same
(type, time) (day files share their 00:00 reading), keep it sorted. The result is a new
`ForecastSet`, whose identity changes only when data changes, so selectors (§5.3) can skip work.

**Status** is per source *for the current `timeRange`*: a missing tide file for a day outside the
view doesn't mark the view's tide as `error`.

**Retry** (the button in an error state) calls `load(timeRange, onUpdate)` again.

### 4.3 Errors

| What happens | Status | What the user sees |
|---|---|---|
| Open-Meteo slower than 5 s | `error: timeout` (or `stale` if cached) | Weather metrics: "Couldn't load forecast" + Retry + source link |
| Open-Meteo returns unexpected JSON | `error: parse` | Same |
| Tide file 404 or unreadable | tide `error` | Tide metrics: "Couldn't load tides" + Retry + source link |
| Source loaded, no readings in the range | `fresh` or `stale` | "No forecast for this date" (with "· as of …" when stale) |
| Readings more than 2 h apart (`MAX_GAP`) | unchanged | "—" + "No forecast for this time"; the chart breaks its line |
| Offline, cache within 24 h | `stale` | Numbers + "as of 7:42 AM" |
| `localStorage` full or blocked | cache skipped | Nothing; the page works without it |

---

## 5. View-model layer

### 5.1 State and actions (`viewmodel/store.ts`, `viewmodel/actions.ts`)

```ts
interface AppState {
  selection: Selection;   // what the user picked; timeRange = dayRange(selection.startDay, selection.days)
  cursor: Instant;        // a whole minute inside timeRange
  followNow: boolean;     // cursor tracks the clock
}
```

`timeRange` is derived by `selectTimeRange(state)`, never stored. Store: `createStore(initial)` →
`{ get, set(next), subscribe(fn) → unsubscribe }`, about 20 lines.

| Action (one per human action) | Rule |
|---|---|
| `init(now)` | `selection = {dayKeyOf(now), 1}`, `cursor = toMinute(now)`, `followNow: true` |
| `pickDate(s, day, now)` | clamp to `available`; today → cursor to now, `followNow: true`; other days → `onDay(s.cursor, day)`, `followNow: false` |
| `pickLength(s, days, now)` (Later) | clamp so timeRange stays inside `available` |
| `moveCursor(s, t)` | `toMinute(t)`, clamped to `timeRange`; `followNow: false` |
| `goNow(s, now)` | as `init`, keeping `selection.days` |
| `tick(s, now)` | each minute boundary; if `followNow`, follow the clock (and the date at midnight); a selection that fell before today moves to today |

Keys: ←/→ 1 minute, PageUp/PageDown 1 hour, Home/End the edges of `timeRange`, all via `moveCursor`.
Invariants checked by tests: `cursor % MINUTE === 0`; `timeRange.start ≤ cursor < timeRange.end`;
`timeRange` inside `available`.

### 5.2 View models (display-ready; views format nothing)

Every data view model carries the same `Status`, so loading / stale / error look the same everywhere.

```ts
interface Status { state: LoadState; note?: string }        // note: "as of 7:42 AM", "Couldn't load forecast"

interface HeroMetricVM {
  text: { label: string; value: string; unit: string; detail?: string;     // "Tide" · "2.9" · "\u2009ft" · "Next high 7:04 PM · 5.8 ft"
          reason?: string; trend?: string };                                // reason: why "—" (data arrived); trend: "Rising"
  trend?: Trend;
  icon: IconId;
  rotateDeg?: number;                                        // windDirection only: arrow points downwind
  status: Status;
  sourceUrl: string;
}

interface CursorVM {                                         // the hover card and the range input
  t: Instant; label: string; isNow: boolean;                 // "Wed, Dec 30 · 4:12 PM"
  min: Instant; max: Instant; ariaValueText: string;
  rows: HeroMetricVM[];                                      // the same component, a subset chosen in markup
}

interface ChartVM {                                          // handed to uPlot (§6)
  id: ChartId;
  timeRange: TimeRange;
  title: string;                                             // "Tide · ft"
  series: { type: NumberTypeId; style: "area" | "bars" | "line"; color: ColorToken; points: readonly [Instant, number | null][] }[];
  marks: { t: Instant; value: number; label: string }[];     // "High · 5:46 PM · 6.2 ft"
  arrows?: { t: Instant; rotateDeg: number }[];              // wind direction, every 3 h
  night: { start: Instant; end: Instant }[];                 // from daylight
  ticks: { t: Instant; label: string }[];                    // every 3 wall-clock hours: "12a" … "9p"
  yRange: [number, number];                                  // fixed per chart (tide includes 0), widened only past it
  now?: Instant;                                             // the "now" line, when now is inside timeRange
  status: Status;
  sourceUrl: string;
}

interface SelectionVM { startDay: DayKey; days: number; label: string; isToday: boolean; min: DayKey; max: DayKey; prev?: DayKey; next?: DayKey; }
interface TableVM     { columns: string[]; rows: string[][]; status: Status }   // daily tides
interface SourceVM    { id: SourceId; name: string; url: string; compareUrl?: string; status: Status }
interface DayTableVM   { title: string; columns: string[]; rows: DayTableRowVM[]; updated: string; status: Status }
// selectDayTable: rows start 4a, 7a, 10a, 1p, 4p, 7p wall-clock; windows [start, start+3h), the last to 9p.
// Values at the row start; gust = max in the window; rain total + max chance only when it rains;
// a high/low inside the window adds its time. updated = fetch time, + the cache's fresh period, sources.
interface DaySummaryVM { items: { label: string; value: string }[]; status: Status }   // "Rain" · "0.24\u2009in"
// ChartVM also carries summary?: string — "High 55°F · Low 46°F", "Total 0.24 in · chance up to 60%", "2–9 kt · gusts to 19 kt".
// Both come from selectDayStats(set, timeRange) → { rainTotal, rainChanceMax, tempHigh, tempLow, sunrise, sunset, feelsHigh, feelsLow, sky (most severe),
// windMin, windMax, gustMax, humidityMin, humidityMax (sunrise→sunset) }, each null without data.
```

Example `selectHeroMetrics` output at 3:15 PM, 2026-12-31 (abridged; values illustrative). For a
category type, `text.value` is its `copy.ts` wording ("Fog", "Day") and `unit` is empty.

```json
[
  { "text": { "label": "Tide", "value": "2.9", "unit": "\u2009ft", "detail": "Next high 7:04 PM · 5.8 ft", "trend": "Rising" },
    "trend": "rising", "icon": "wave", "status": { "state": "fresh" },
    "sourceUrl": "https://tidesandcurrents.noaa.gov/stationhome.html?id=9414523" },
  { "text": { "label": "Wind", "value": "5", "unit": "\u2009kt" }, "icon": "wind", "status": { "state": "fresh" },
    "sourceUrl": "https://open-meteo.com/" },
  "… Gusts (7 kt) and Direction (\"E\", rotateDeg 268: from 88°, arrow downwind) follow the same shape …",
  { "text": { "label": "Daylight", "value": "Day", "unit": "", "detail": "Sunrise 7:23 AM · Sunset 5:00 PM" },
    "icon": "sun", "status": { "state": "fresh" }, "sourceUrl": "https://open-meteo.com/" }
]
```

### 5.3 Selectors (pure, memoised on input identity)

```ts
selectTimeRange(state): TimeRange
selectAvailable(now): TimeRange
selectSelection(state, now): SelectionVM
selectHeroMetrics(state, set, now, ids?: readonly HeroMetricId[]): HeroMetricVM[]   // ids = a container's constant subset; now: stale-note dates
selectCursor(state, set, rowIds: readonly HeroMetricId[], now): CursorVM   // now: isNow, and the date in the label when not today
selectChart(id: ChartId, state, set, now): ChartVM           // depends on timeRange + set (+ now, once a minute), NOT cursor
selectTideTable(state, set, now): TableVM
selectSources(set, now): SourceVM[]
```

A drag step recomputes only `selectCursor` / `selectHeroMetrics` (binary searches), batched per
animation frame; `selectChart` is reused until timeRange or data changes.

### 5.4 Presentation registries (`model/presentation.ts`)

What appears on screen, keyed by forecast type. All ids are type-checked.

```ts
export const HeroMetrics = {
  tide:                { icon: "wave", trend: true, detail: "nextTide" },
  wind:                { icon: "wind" },
  windGust:            { icon: "gust" },
  windDirection:       { icon: "arrow" },
  temperature:         { icon: "thermometer" },
  precipitationChance: { icon: "drop" },
  precipitationAmount: { icon: "rain" },
  sky:                 { icon: "cloud" },
  daylight:            { icon: "sun", detail: "sunTimes" },     // detail: "Sunrise 7:23 AM · Sunset 5:00 PM" for the cursor's day
} as const satisfies Partial<Record<ForecastTypeId, HeroMetricDef>>;
export type HeroMetricId = keyof typeof HeroMetrics;

export const Charts = {
  tide:          { series: [{ type: "tide", style: "area", color: "tide" }], marks: ["highTide", "lowTide"], night: true },
  wind:          { series: [{ type: "wind", style: "bars", color: "wind" }, { type: "windGust", style: "line", color: "gust" }], arrows: "windDirection", night: true },
  temperature:   { series: [{ type: "temperature", style: "line", color: "temp" }], night: true },
  precipitation: { series: [{ type: "precipitationAmount", style: "bars", color: "precip" }] },
} as const satisfies Record<string, ChartDef>;
export type ChartId = keyof typeof Charts;
```

---

## 6. View layer (shape fixed; the look is open)

- Liquid components render the static skeleton with slots: `hero-metric.liquid`, `time-chart.liquid`,
  `hover-card.liquid`, `date-bar.liquid`, `data-table.liquid`, `source-list.liquid`, `status-note.liquid`.
  Rules, states and the component list: [design system](design-system.md).
- Containers (the hover cards) list hero-metric slots with
  `data-ids="tide,wind,windGust"`; which metrics and in what order is markup, not code. Unknown ids
  fail a test.
- **Charts: uPlot** (23 KB gzipped, checked; Chart.js was 64 KB). `timeChart.mount(el).render(vm)` turns a
  `ChartVM` into uPlot data (x in seconds, `null` gaps kept) and options, skipping unchanged view models;
  colours are read from the CSS tokens and re-read on a theme change (charts rebuilt). The store's one
  cursor draws a dashed DOM line over every chart; the hover card shows `CursorVM.rows`, so values come
  from `valueAt` (exact to the minute), not from uPlot's nearest point.
- The cursor is also a native range input (`min`/`max` from `timeRange`, one-minute `step`,
  `aria-valuetext`); pointer drag and keys both call `moveCursor`. Charts are canvas, so the range
  input and the tides table are the accessible path.

What the final layout looks like is in [PLAN: Next](../PLAN.md#next).

---

## 7. Extending

| Change | Touch | Don't touch |
|---|---|---|
| New forecast type from Open-Meteo (UV, visibility) | one `ForecastTypes` entry (+ `Units` if new); one field-map line + refreshed fixture in `open-meteo.ts`; `copy.ts` wording (compiler asks); a `HeroMetrics` / `Charts` entry to show it | service, lookup, store, selectors, views |
| New category (e.g. sea state) | a new enum + a `ForecastTypes` entry with `kind: "category"` | the same |
| New source (e.g. NWS as backup) | a provider file + fixture; add to `providers` in `app.ts`; `Sources` entry | model, view models, views |
| "Measured now" from NOAA | `NoaaObservedProvider` + a `kind` field (`forecast` / `observed`) on `Forecast` | selectors add one detail line |
| °C switch | `format.ts` + a `units` field in `AppState` | model, service |
| Go/no-go verdict | one selector `selectVerdict(state, set, thresholds)` | everything else |

---

## 8. Contract tests (names are the contract; bodies come with each commit)

- `time: dayRange(day, 1).start is Pacific midnight in winter and summer`
- `time: dayRange lasts 23 h on 2027-03-14, 25 h on 2027-11-07, 71 h for 3 days from 2027-03-13, 384 h for 16 days`
- `time: onDay maps a skipped 2:30 AM to 3:30 AM; keeps 7:00 AM across DST`
- `time: formatTime labels the repeated 1 AM hour PDT then PST`
- `lookup: line, shortestTurn (350→10 passes 0), hourEnding, hold, none; null neighbour → null`
- `lookup: valueAt(tide) is defined at 11:59 PM (tide file carries the next 00:00)`
- `lookup: trendAt rising/falling/steady; nextOf finds 7:04 PM high after 3:15 PM`
- `open-meteo: fixture parses to 1,536 × 3 wind forecasts, 384 × 4 hourly, 32 daylight; unknown weather code → Sky.unknown`
- `noaa: fixture parses to 15-min tide and NOAA's high/low times for the day`
- `tide file: holds Forecast objects (schema v1); ends at the next day's 00:00; today → +15 plus 60 days exist`
- `service: fresh cache skips fetch; stale paints then refetches; timeout → error; failure keeps stale`
- `service: load(timeRange) fetches only the tide files inside it; Open-Meteo once for all 16 days`
- `actions: pickDate keeps wall-clock time and clamps to available; tick moves a past selection to today`
- `selectors: hero metrics at 3:15 PM on the fixtures equal the expected text`
- `presentation: every data-ids value is a HeroMetricId; every ChartVM status renders`
- `layers: no import crosses the layer table`
- `gate: tsc --noEmit passes with strict settings`
