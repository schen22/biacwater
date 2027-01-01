# System design

How BIAC Water turns two public APIs into the page: the time model, the data model, the
data service and the view-model layer. What to build and why: [PRD](../prd.md). Status and
decisions: [PLAN](../PLAN.md). Colours, type and spacing: [design system](design-system.md).

**TL;DR** — Every time is an epoch-ms `Instant`; Pacific time appears only when formatting.
What the user picks (a start day and a length) becomes one explicit `TimeRange` in one function,
`dayRange`, and that range is passed unchanged to the service, the tide files, the charts and
the cursor.
Every measured thing is a `Series` on a regular time grid (`start + i × step`), so the value at
any cursor time is one index calculation. Providers turn raw API JSON into `Series`; the
`WeatherService` merges them into one immutable `ForecastSet`; pure selectors turn
`(AppState, ForecastSet)` into view models; views only render view models.

**Terms**

| Term | Meaning |
|---|---|
| Instant | A point in time: milliseconds since 1970-01-01 UTC (a JS `number`) |
| DayKey | A Pacific calendar day, `"YYYY-MM-DD"` |
| Selection | What the user picked: `{startDay, days}` |
| TimeRange | `{start, end}` instants, end exclusive; every query carries one |
| Quantity | One measurable thing with one canonical unit, e.g. `windGust` in kt (`QuantityId`) |
| Series | Values of one quantity on a regular grid of instants |
| Provider | Adapter that fetches one source and returns `Series` |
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
| Model | `src/assets/js/model/` | nothing | time, types, `valueAt`, metric registry |
| Service | `src/assets/js/service/` | model | HTTP, JSON shapes of each API, cache |
| View model | `src/assets/js/viewmodel/` | model | state, formatting, copy; **not** HTTP or DOM |
| View | `src/assets/js/view/` + `src/_includes/components/` | viewmodel | DOM, SVG, events |
| Composition root | `src/assets/js/app.ts` | all | wiring only, no logic |

`test/layers.test.ts` parses the `import` lines and fails when a file crosses this table. The
build (`src/_data/tides.ts`) imports `service/providers/noaa-tide.ts`, so the build and the
browser share one parser.

### 1.1 Language and typing

- **TypeScript, `strict`**, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and
  `erasableSyntaxOnly` (no `enum` keyword, no namespaces).
- **Browser:** `esbuild` bundles `app.ts` into one minified `app.js` at build time (an
  `eleventy.before` hook). One file instead of ~20 modules avoids a chain of requests.
- **Tests and build scripts:** Node 24 runs `.ts` directly (checked: type stripping works, the
  `enum` keyword is rejected). No compile step for tests.
- **Gate:** `tsc --noEmit` in `gate:fast` and `gate`. Dev dependencies added: `typescript`, `esbuild`.
- **Untyped edges:** API JSON enters as `unknown`. Each provider's `parse` checks every field it
  reads and throws a `parse` error otherwise. No validation library until a second source needs it.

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

Five public functions. There are no "steps": `valueAt` answers for any instant, and the sampling
interval belongs to each `Series`, not to time.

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
`full` → "Wed, Dec 30 · 4:12 PM".

| Use | With `time.ts` |
|---|---|
| Default view on load | `dayRange(dayKeyOf(now), 1)` |
| How far ahead data exists | `available = dayRange(dayKeyOf(now), 16)`, the same span as Open-Meteo's `forecast_days=16` (384 h) |
| Cursor moves by the minute | `moveCursor(s, toMinute(t))`, clamped to `range` |
| Range input (keyboard, screen reader) | `min = range.start`, `max = range.end − MINUTE`, `step = MINUTE`, `aria-valuetext = formatTime(cursor, "full")` |
| Chart x position | `(t − range.start) / (range.end − range.start)` |
| Chart ticks (12a 3a 6a …) | each 3-hour wall-clock mark inside `range`, labelled with `formatTime` (adding 3 h from `start` mislabels DST days) |
| Previous / next day buttons | `dayKeyOf(range.start − MINUTE)` / `dayKeyOf(range.end)` |
| Date picker limits | `dayKeyOf(available.start)` … `dayKeyOf(available.end − MINUTE)` |
| Tide files for a range | walk `dayRange(day, 1)` from `range.start` until `range.end` |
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
| 3 | | `range = dayRange("2026-12-31", 1)` | Dec 31 00:00 → Jan 1 00:00 (24 h) |
| 4 | | `cursor = toMinute(now)`, `followNow = true` | 3:15 PM |
| 5 | | `available = dayRange("2026-12-31", 16)` | Dec 31 00:00 → Jan 16 00:00 (384 h) |
| 6 | Page asks for data | `weather.load(range, onUpdate)` | |
| 6a | ↳ weather | `OpenMeteoProvider`: one request for `available`, cached | 16 days in memory |
| 6b | ↳ tide | `TideFileProvider`: the files for the days in `range` | `/data/tide/2026-12-31.json` |
| 7 | Numbers appear | `selectHeroMetrics(state, set)` at `cursor` | tide, wind, air … |
| 8 | Graphs appear | `selectChart(id, state, set)`: x from `range.start` to `range.end` | |
| 9 | Drags to 4:12 PM | `moveCursor(s, t)`: whole minute, clamped to `range` | readout updates; no data calls |
| 10 | Picks Jan 3 | `pickDate(s, "2027-01-03")` → `range = dayRange("2027-01-03", 1)` → `weather.load(range)` | weather from memory; fetches `2027-01-03.json` |
| 11 | Picks a 3-day view (Later) | `pickLength(s, 3)` → Jan 3 00:00 → Jan 6 00:00 | fetches the Jan 4 and 5 files |
| 12 | Custom start/end (Later) | the user's two instants are the `TimeRange`; `dayRange` is skipped | |

---

## 3. Data model

### 3.1 Enums: one registry per idea, types derived from it

No unit, quantity, trend or status is written as a bare string anywhere else. Each lives in one
`as const` object in `model/enums.ts`. The TypeScript type comes from the object, so adding an
entry is the only step, and the compiler lists every place that must handle it.

```ts
// model/enums.ts — the pattern, used for every enum below
export const Trend = { rising: "rising", falling: "falling", steady: "steady" } as const;
export type Trend = (typeof Trend)[keyof typeof Trend];     // "rising" | "falling" | "steady"
```

| Enum | Values today | Adds a value when |
|---|---|---|
| `Dimension` | speed, length, temperature, ratio, angle, code | a new kind of measurement |
| `UnitId` | knots, feet, fahrenheit, celsius, inches, percent, degrees, wmo | a new unit |
| `QuantityId` | tideHeight, windSpeed, windGust, windDir, airTemp, precipAmount, precipChance, skyCode | a new weather condition |
| `Interp` | linear, circular, nearest, bucketEnding | a new rule between samples |
| `Trend` | rising, falling, steady | — |
| `ExtremeType` | high, low | — |
| `SourceId` | noaa, openMeteo | a new provider |
| `LoadState` | loading, fresh, stale, error | — |
| `LoadError` | timeout, http, parse, offline | — |
| `SkyCondition` | clear, partlyCloudy, cloudy, fog, drizzle, rain, showers, thunder | a new WMO code group |

Enums that carry data are registries: `as const satisfies Record<…, Def>` checks every entry's
shape while keeping its literal values.

```ts
export const Units = {
  knots:      { symbol: "kt", dimension: "speed" },
  feet:       { symbol: "ft", dimension: "length" },
  fahrenheit: { symbol: "°F", dimension: "temperature" },
  celsius:    { symbol: "°C", dimension: "temperature" },
  inches:     { symbol: "in", dimension: "length" },
  percent:    { symbol: "%",  dimension: "ratio" },
  degrees:    { symbol: "°",  dimension: "angle" },
  wmo:        { symbol: "",   dimension: "code" },
} as const satisfies Record<string, { symbol: string; dimension: Dimension }>;
export type UnitId = keyof typeof Units;

export const Quantities = {
  tideHeight:   { unit: "feet",       interp: "linear",       datum: "MLLW" },
  windSpeed:    { unit: "knots",      interp: "linear" },
  windGust:     { unit: "knots",      interp: "linear" },
  windDir:      { unit: "degrees",    interp: "circular" },
  airTemp:      { unit: "fahrenheit", interp: "linear" },
  precipAmount: { unit: "inches",     interp: "bucketEnding" },
  precipChance: { unit: "percent",    interp: "bucketEnding" },
  skyCode:      { unit: "wmo",        interp: "nearest" },
} as const satisfies Record<string, { unit: UnitId; interp: Interp; datum?: string }>;
export type QuantityId = keyof typeof Quantities;
export type UnitOf<Q extends QuantityId> = (typeof Quantities)[Q]["unit"];

export const SkyConditions = {          // WMO weather code → condition (Open-Meteo's weather_code)
  clear: [0], partlyCloudy: [1, 2], cloudy: [3], fog: [45, 48],
  drizzle: [51, 53, 55, 56, 57], rain: [61, 63, 65, 66, 67], showers: [80, 81, 82], thunder: [95, 96, 99],
} as const satisfies Record<string, readonly number[]>;
export type SkyCondition = keyof typeof SkyConditions;
```

Where the compiler forces completeness (a missing entry is a type error, not a runtime bug):
- `copy.ts`: `Record<QuantityId | Trend | SkyCondition | LoadState, string>`: every value has wording.
- `format.ts`: `Record<Dimension, Formatter>` and a `convert(value, from: UnitId, to: UnitId)`
  that only accepts two units with the same `Dimension` (°F → °C compiles, kt → ft doesn't).
- Each provider's mapping: `Partial<Record<QuantityId, string>>` (Open-Meteo field names).
- `switch` over any enum ends in `assertNever(x)`.

`Interp` rules, for `i = (t − start) / stepMs`:
- `linear` — mix `values[⌊i⌋]` and `values[⌈i⌉]` by the fraction of `i`.
- `circular` — as linear, along the shorter way round the circle (350° → 10° passes 0°).
- `nearest` — `values[round(i)]`.
- `bucketEnding` — `values[⌈i⌉]`: Open-Meteo's hourly precipitation at 16:00 is the total for
  15:00–16:00, so a cursor at 15:15 reads the 16:00 sample. (From Open-Meteo's docs; the fixture
  test in commit 1 pins it down.)
- A `null` neighbour, or `t` outside the series → `null` (shown as "—").

Canonical units are the registry's `unit`. Converting (°C later) happens only in `format.ts`,
via `convert`; the model never holds two units of one quantity.

### 3.2 Types (`model/types.ts`)

Branded primitives stop the classic mix-ups at compile time: seconds vs milliseconds, a DayKey vs
any string. They exist only in types (no runtime cost) and are created only by `time.ts`.

```ts
declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };
export type Instant = Brand<number, "Instant">;   // epoch ms; only from fromUnixSeconds/fromUtc/at/toMinute
export type DayKey  = Brand<string, "DayKey">;    // "YYYY-MM-DD", Pacific; only from dayKeyOf or a validated date-picker value
export interface TimeRange { readonly start: Instant; readonly end: Instant; }   // end exclusive; only from dayRange (or, later, two user-picked instants)
export interface Selection { readonly startDay: DayKey; readonly days: number; }   // what the user picked
export type StepMs  = 900_000 | 3_600_000;        // 15 min | 1 h

export interface Series<Q extends QuantityId = QuantityId> {   // a regular grid: t_i = start + i * stepMs
  readonly quantity: Q;                          // unit and interp come from Quantities[Q], not stored here
  readonly start: Instant;
  readonly stepMs: StepMs;
  readonly values: readonly (number | null)[];   // null = missing sample
  readonly sourceId: SourceId;
}

export interface Extreme { readonly t: Instant; readonly value: number; readonly type: ExtremeType; }
export interface SunDay  { readonly day: DayKey; readonly sunrise: Instant; readonly sunset: Instant; }

export interface Source { readonly id: SourceId; readonly name: string; readonly url: string; readonly compareUrl?: string; }
export type SourceStatus =                       // a union, so "error" always has a reason and "fresh" a time
  | { readonly state: "loading" }
  | { readonly state: "fresh" | "stale"; readonly fetchedAt: Instant }
  | { readonly state: "error"; readonly error: LoadError; readonly fetchedAt?: Instant };

export interface ProviderResult {
  readonly series: readonly Series[];
  readonly extremes?: readonly Extreme[];
  readonly sun?: readonly SunDay[];
  readonly fetchedAt: Instant;
}

export interface ForecastSet {                   // immutable; the service replaces it, never edits it
  readonly series: { readonly [Q in QuantityId]?: readonly Series<Q>[] };   // segments sorted, non-overlapping
  readonly extremes: readonly Extreme[];
  readonly sun: readonly SunDay[];
  readonly status: Readonly<Record<SourceId, SourceStatus>>;
}
```

Why a regular grid rather than `{t, value}[]`: both APIs already return fixed steps, lookup is
one division instead of a search, the JSON is about half the size, and the cursor drag does
no allocation.

Why `Series[]` segments per quantity: Open-Meteo gives one 16-day segment, and tides arrive one
file per day. `valueAt` picks the segment containing `t` (at most 16, scanned in order).

### 3.3 Values at the cursor (`model/interp.ts`)

```js
valueAt(set: ForecastSet, q: QuantityId, t: Instant): number | null
seriesAt(series: Series, t: Instant): number | null
nextExtreme(set: ForecastSet, t: Instant): Extreme | null     // first extreme with e.t > t
trendAt(set: ForecastSet, q: QuantityId, t: Instant): Trend | null  // sign of the next step's change
```

Worked example, cursor at **3:15 PM, 2026-12-31** → `t = 1798758900000`:

| Quantity | Segment start | stepMs | `i` | Reads |
|---|---|---|---|---|
| `windSpeed` | 1798704000000 | 900000 | 61 | `values[61]` exactly |
| `airTemp` | 1798704000000 | 3600000 | 15.25 | 75 % of `values[15]` + 25 % of `values[16]` |
| `precipAmount` | 1798704000000 | 3600000 | 15.25 | `values[16]` (the 3–4 PM total) |
| `tideHeight` | 1798704000000 (today's file) | 900000 | 61 | `values[61]` |

### 3.4 Files and cache entries (the contracts between lanes)

`/data/tide/2026-12-31.json` — written at build time, read by `TideFileProvider`:

```json
{
  "v": 1,
  "day": "2026-12-31",
  "start": 1798704000000,
  "stepMs": 900000,
  "values": [5.12, 5.48, "… one per 15 min from start, through the next day's 00:00 (97 values; 93 or 101 on DST days)"],
  "extremes": [
    { "t": 1798727280000, "value": 8.06, "type": "high" },
    { "t": 1798751580000, "value": 1.31, "type": "low" },
    { "t": 1798772640000, "value": 5.84, "type": "high" }
  ]
}
```

`localStorage["biacwater:v1:openMeteo"]` — `{ "v": 1, "result": ProviderResult }`. `fetchedAt`
inside the result decides its state: under 30 min `fresh`, 30 min – 24 h `stale`, older or
unreadable → ignored. Bumping `v` retires old entries.

---

## 4. Data service

### 4.1 Provider interface

```ts
interface Provider {
  source: Source;
  quantities: readonly QuantityId[];   // what it can supply
  load(range: TimeRange, ctx: { signal: AbortSignal; now: Instant; available: TimeRange }): Promise<ProviderResult>;
}
```

Each provider is two parts: a thin `load` (builds the URL, calls `fetch`) and a pure
`parse(raw, ctx) → ProviderResult` that tests run on saved fixtures.

| Provider | Runs | One request covers | Notes |
|---|---|---|---|
| `OpenMeteoProvider` | browser | always `available` (all 16 days), whatever `range` asks; all weather quantities, sun times | `forecast_days=16`, `minutely_15`, `hourly`, `daily`, `timeformat=unixtime`, kn/°F/inch |
| `TideFileProvider` | browser | the day files inside `range`, in parallel | same origin; long `Cache-Control` |
| `NoaaTideProvider` | build | 13 months, 15-min + high/low | `time_zone=gmt`, `datum=MLLW`, `interval=15` and `hilo` |

### 4.2 `WeatherService`

```ts
createWeatherService({ providers, cache, fetch, now, timeoutMs = 5000 }): {
  load(range: TimeRange, onUpdate: (set: ForecastSet) => void): Promise<ForecastSet>;
      // call it on every range change: providers whose data already covers `range` return at once
  prefetch(range: TimeRange): void;   // idle time: tide files for `available`
}
```

What `load` does:
1. Emit a set with every source `loading`.
2. For each provider, in parallel:
   - **Cache:** `fresh` → merge and emit, no fetch. `stale` → merge and emit, then fetch.
   - **Fetch:** `parse`, write to the cache, merge and emit `fresh`.
   - **Timeout or failure:** if stale data exists, keep it with state `stale`; otherwise `error`.
3. Resolve once every provider has settled.

Merging returns a new `ForecastSet`. Identity changes only when data changes, which lets the
selectors in §5.3 skip work.

### 4.3 Errors

| What happens | Status | What the user sees |
|---|---|---|
| Open-Meteo slower than 5 s | `error: timeout` (or `stale` if cached) | Weather cards: "Couldn't load forecast" + Retry + source link |
| Open-Meteo returns unexpected JSON | `error: parse` | Same as above |
| Tide file 404 (past the build's year) | tide `error` | Tide card: "No tide data for this date" |
| Offline, cache within 24 h | `stale` | Numbers + "as of 7:42 AM" |
| `localStorage` full or blocked | cache skipped silently | Nothing; page works without a cache |

---

## 5. View-model layer

### 5.1 State and actions (`viewmodel/store.ts`, `viewmodel/actions.ts`)

```ts
interface AppState {
  selection: Selection;   // what the user picked; range = dayRange(selection.startDay, selection.days)
  cursor: Instant;        // a whole minute inside range
  followNow: boolean;     // cursor tracks the clock
}
```

`range` is derived by `selectRange(state)` (memoised), never stored, so it can't disagree with the
selection.

Store: `createStore(initial)` → `{ get, set(next), subscribe(fn) → unsubscribe }`, about 20 lines.

Actions are pure `(state, …) → state`, one per human action:

| Action | Rule |
|---|---|
| `init(now)` | `selection = {dayKeyOf(now), 1}`, `cursor = toMinute(now)`, `followNow: true` |
| `pickDate(s, day, now)` | `selection.startDay = day` (clamped to `available`); today → cursor to now, `followNow: true`; other days → `onDay(s.cursor, day)`, `followNow: false` |
| `pickLength(s, days)` (Later) | `selection.days = days`, clamped so the range stays inside `available` |
| `moveCursor(s, t)` | `toMinute(t)`, clamped to `range`; `followNow: false` |
| `goNow(s, now)` | same as `init`, keeping `selection.days` |
| `tick(s, now)` | on each minute boundary; if `followNow`, move to `toMinute(now)` (and the selection to today at midnight); if the selection has fallen before today, move it to today |

Keys: ←/→ move 1 minute, PageUp/PageDown 1 hour, Home/End the range's edges, all via `moveCursor`.

Invariants checked by tests: `cursor % MINUTE === 0`; `range.start ≤ cursor < range.end`;
`range` lies inside `available`.

### 5.2 View models

```ts
interface HeroMetricVM {
  id: HeroMetricId;                 // keys of heroMetrics in metrics.ts
  label: string;                    // "Tide"
  value: string;                    // "4.2"  ("—" when missing)
  unit: string;                     // "ft"
  detail?: string;                  // "Next low 12:38 AM · 2.2 ft"
  trend?: Trend;
  dirDeg?: number;                  // wind arrow rotation
  status: LoadState;
  asOf?: string;                    // "as of 7:42 AM" when stale
  sourceUrl: string;
}

interface CursorVM { t: Instant; label: string; isNow: boolean; min: Instant; max: Instant; ariaValueText: string; }
interface SelectionVM { startDay: DayKey; days: number; label: string; isToday: boolean; min: DayKey; max: DayKey; prev?: DayKey; next?: DayKey; }

interface ChartVM {                  // drawing units: x 0–1000 across the day, y 0–100 top to bottom
  id: ChartId;
  paths: { d: string; role: "line" | "area" | "bars" | "gust" }[];
  marks: { x: number; y: number; label: string; type: ExtremeType }[];
  nightBands: { x0: number; x1: number }[];
  xTicks: { x: number; label: string }[];   // 12a 6a 12p 6p
  yTicks: { y: number; label: string }[];
  arrows?: { x: number; deg: number }[];    // wind direction, every 3 h
}

interface RowVM    { type: ExtremeType; time: string; value: string; }   // daily tides table
interface SourceVM { id: SourceId; name: string; url: string; compareUrl?: string; state: LoadState; }
```

Example `selectHeroMetrics` output at 3:15 PM, 2026-12-31:

```json
[
  { "id": "tide", "label": "Tide", "value": "2.9", "unit": "ft", "trend": "rising",
    "detail": "Next high 7:04 PM · 5.8 ft", "status": "ok", "sourceUrl": "https://tidesandcurrents.noaa.gov/stationhome.html?id=9414523" },
  { "id": "wind", "label": "Wind", "value": "5", "unit": "kt", "detail": "gusts 7 · E", "dirDeg": 88,
    "status": "ok", "sourceUrl": "https://open-meteo.com/" },
  { "id": "temp", "label": "Air", "value": "55", "unit": "°F", "status": "stale", "asOf": "as of 2:48 PM",
    "sourceUrl": "https://open-meteo.com/" }
]
```
(Values in the example are illustrative.)

### 5.3 Selectors (pure, memoised on input identity)

```ts
selectRange(state): TimeRange
selectAvailable(now): TimeRange
selectSelection(state, now): SelectionVM
selectCursor(state, set): CursorVM
selectHeroMetrics(state, set, ids?: readonly HeroMetricId[]): HeroMetricVM[]   // ids picks a subset for a container
selectChart(id: ChartId, state, set): ChartVM                      // depends on range + set, NOT cursor
selectCursorX(state): number                                   // 0–1000 across range; the only thing a drag changes
selectTideRows(state, set): RowVM[]
selectSources(set): SourceVM[]
```

Drag cost: `selectChart` results are reused while the range is unchanged; a drag step recomputes
`selectCursorX` + `selectHeroMetrics` (a few index calculations), batched per animation frame.

### 5.4 Registry (`model/metrics.ts`) — the one place a metric is described

```ts
export const heroMetrics = {
  tide: { label: "tideHeight", quantity: "tideHeight", decimals: 1, trend: true, detail: "nextExtreme" },
  wind: { label: "windSpeed",  quantity: "windSpeed",  decimals: 0, detail: ["windGust", "windDir"] },
  temp: { label: "airTemp",    quantity: "airTemp",    decimals: 0 },
} as const satisfies Record<string, HeroMetricDef>;   // HeroMetricDef.quantity: QuantityId, so a typo fails to compile
export type HeroMetricId = keyof typeof heroMetrics;

export const charts = {
  tide: { quantities: ["tideHeight"], style: "area", marks: "extremes", night: true },
  wind: { quantities: ["windSpeed", "windGust"], style: "bars", arrows: "windDir" },
} as const satisfies Record<string, ChartDef>;
export type ChartId = keyof typeof charts;
```

`label` is a key of `copy.ts` (typed, so it must exist); tests read the same keys. The view's
`data-ids` attribute is parsed against `HeroMetricId` and unknown ids fail a test.

---

## 6. View layer (shape fixed; the look is open)

- Liquid components render the static skeleton with slots: `hero-metric.liquid`
  (`data-hero="tide"`), `chart.liquid` (`data-chart="tide"`), `date-bar.liquid`, `cursor.liquid`.
- `render*(el, vm)` functions are idempotent and write only text, attributes and SVG `d`.
- Containers (summary card, phone strip, desktop cursor card) are lists of `hero-metric`
  slots with `data-ids="tide,wind,gust"`; which metrics and in what order is markup, not code.
- The cursor is a native range input (`min`/`max` from `range`, `step` one minute,
  `aria-valuetext`) layered with pointer drag on the charts; both call `moveCursor`.

What the final layout looks like is in [PLAN: Next](../PLAN.md#next).

---

## 7. Extending

| Change | Touch | Don't touch |
|---|---|---|
| New quantity from Open-Meteo (UV, visibility) | one entry in `Quantities` (+ `Units` if new); one mapping line + fixture in `open-meteo.ts`; hero/chart registry entry; `copy.ts` entry (the compiler asks for it) | service, store, selectors, views |
| New source (e.g. NWS as backup) | new provider file + fixture; add to `providers` in `app.js`; service picks the first provider that lists a quantity, the next one on error | model, view models, views |
| "Measured now" from NOAA | `NoaaObservedProvider` returning a 1-point `Series` per quantity + `kind: "observed"` on `Series` | selectors only add a detail line |
| °C switch | `format.ts` + a `units` field in `AppState` | model, service |
| Go/no-go verdict | one selector `selectVerdict(state, set, thresholds)` | everything else |

---

## 8. Contract tests (names are the contract; bodies come with each commit)

- `time: dayRange(day, 1).start is Pacific midnight in winter and summer`
- `time: dayRange lasts 23 h on 2027-03-14, 25 h on 2027-11-07, 71 h for 3 days from 2027-03-13, 384 h for 16 days`
- `time: onDay maps a skipped 2:30 AM to 3:30 AM`
- `time: onDay keeps 7:00 AM across DST`
- `time: formatTime labels the repeated 1 AM hour PDT then PST`
- `interp: valueAt is defined at 11:59 PM (tide file carries next 00:00)`
- `interp: linear, circular (350→10 passes 0), nearest, bucketEnding, null neighbour`
- `open-meteo: fixture parses to 1536 wind, 384 hourly, 16 sun days; instants ×1000`
- `noaa: fixture parses to 96 values/day and matches the day's high/low`
- `tide file: schema v1; ends at the next day's 00:00; today → +15 plus 60 days exist`
- `service: fresh cache skips fetch; stale paints then refetches; timeout → error; failure keeps stale`
- `actions: pickDate keeps wall-clock time and clamps to available; tick moves a past selection to today`
- `service: load(range) fetches only the tide files inside range; Open-Meteo is requested once for available`
- `selectors: hero metrics at 3:15 PM on the fixture equal the expected strings`
- `layers: no import crosses the layer table`
- `enums: every QuantityId has copy, a unit whose Dimension has a formatter, and a Series in the fixtures` (the compiler covers copy; this checks the fixtures)
- `gate: tsc --noEmit passes with strict settings`
