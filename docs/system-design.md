# System design

How BIAC Water turns two public APIs into the page: the time model, the data model, the
data service and the view-model layer. What to build and why: [PRD](../prd.md). Status and
decisions: [PLAN](../PLAN.md). Colours, type and spacing: [design system](design-system.md).

**TL;DR** — Every time is an epoch-ms `Instant`; Pacific time appears only when formatting.
Every measured thing is a `Series` on a regular time grid (`start + i × step`), so the value at
any cursor time is one index calculation. Providers turn raw API JSON into `Series`; the
`WeatherService` merges them into one immutable `ForecastSet`; pure selectors turn
`(AppState, ForecastSet)` into view models; views only render view models.

**Terms**

| Term | Meaning |
|---|---|
| Instant | A point in time: milliseconds since 1970-01-01 UTC (a JS `number`) |
| DayKey | A Pacific calendar day, `"YYYY-MM-DD"` |
| Step | One 15-minute slot of a day; the cursor always sits on a step |
| Quantity | One measurable thing with one canonical unit, e.g. `windGust` in kt |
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
| Composition root | `src/assets/js/app.js` | all | wiring only, no logic |

`test/layers.test.js` parses the `import` lines and fails when a file crosses this table. The
build (`src/_data/tides.js`) imports `service/providers/noaa-tide.js`, so the build and the
browser share one parser.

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

### 2.3 `model/time.js` — the only file that knows about Pacific time

```js
export const TZ = "America/Los_Angeles";
export const STEP_MS = 15 * 60 * 1000;

dayStart(day: DayKey): Instant        // Pacific 00:00 of that day
dayEnd(day: DayKey): Instant          // dayStart(next day); exclusive
daySteps(day: DayKey): Instant[]      // dayStart + i × STEP_MS while < dayEnd
dayKeyOf(t: Instant): DayKey
snap(t: Instant): Instant             // round to the nearest step (offsets are whole hours, so UTC rounding = local rounding)
addDays(day: DayKey, n: number): DayKey
formatClock(t: Instant, day?: DayKey): string   // "3:15 PM"; on the fall-back day adds "PDT"/"PST"
formatDay(day: DayKey): string                  // "Thu, Dec 31"
```

`dayStart` uses `Intl.DateTimeFormat(…, {timeZone: TZ})`: guess `Date.UTC(y, m, d, 8)`, read
back the Pacific wall-clock hour, correct by the difference. No date library.

### 2.4 Days are not always 96 steps

| Day | Length | Steps | What's special |
|---|---|---|---|
| normal | 24 h | 96 | — |
| 2027-03-14 (spring forward) | 23 h | 92 | no 2:00–2:45 AM |
| 2027-11-07 (fall back) | 25 h | 100 | 1:00–1:45 AM twice, labelled PDT then PST |

Everything that walks a day uses `daySteps(day)`, never `96`. The cursor slider's `max` is
`daySteps(day).length - 1`.

---

## 3. Data model

### 3.1 Quantities: one measurable thing, one canonical unit, one rule between samples

| Quantity | Unit | Source | Native step | Between samples (`interp`) |
|---|---|---|---|---|
| `tideHeight` | ft above MLLW | NOAA (build) | 15 min | `linear` |
| `windSpeed` | kt | Open-Meteo `minutely_15` | 15 min | `linear` |
| `windGust` | kt | Open-Meteo `minutely_15` | 15 min | `linear` |
| `windDir` | degrees, from | Open-Meteo `minutely_15` | 15 min | `circular` |
| `airTemp` | °F | Open-Meteo `hourly` | 1 h | `linear` |
| `precipAmount` | in, preceding hour | Open-Meteo `hourly` | 1 h | `bucketEnding` |
| `precipChance` | % | Open-Meteo `hourly` | 1 h | `bucketEnding` |
| `skyCode` | WMO weather code | Open-Meteo `hourly` | 1 h | `nearest` |

Canonical units are the display defaults. Converting (°C later) happens only in
`viewmodel/format.js`; the model never holds two units of one quantity.

`interp` rules, for `i = (t − start) / stepMs`:
- `linear` — mix `values[⌊i⌋]` and `values[⌈i⌉]` by the fraction of `i`.
- `circular` — as linear, along the shorter way round the circle (350° → 10° passes 0°).
- `nearest` — `values[round(i)]`.
- `bucketEnding` — `values[⌈i⌉]`: Open-Meteo's hourly precipitation at 16:00 is the total for
  15:00–16:00, so a cursor at 15:15 reads the 16:00 sample. (From Open-Meteo's docs; the fixture
  test in commit 1 pins it down.)
- A `null` neighbour, or `t` outside the series → `null` (shown as "—").

### 3.2 Types (`model/types.js`, JSDoc)

```ts
type Instant = number;          // epoch ms
type DayKey = string;           // "YYYY-MM-DD", Pacific
type Quantity = "tideHeight" | "windSpeed" | "windGust" | "windDir"
              | "airTemp" | "precipAmount" | "precipChance" | "skyCode";
type Interp = "linear" | "circular" | "nearest" | "bucketEnding";

interface Series {               // a regular grid: t_i = start + i * stepMs
  quantity: Quantity;
  unit: string;                  // canonical, e.g. "kt"
  interp: Interp;
  start: Instant;
  stepMs: number;                // 900000 (15 min) or 3600000 (1 h)
  values: (number | null)[];     // null = missing sample
  sourceId: SourceId;
}

interface Extreme { t: Instant; value: number; type: "high" | "low"; }   // tide
interface SunDay  { day: DayKey; sunrise: Instant; sunset: Instant; }

type SourceId = "noaa" | "open-meteo";
interface Source { id: SourceId; name: string; url: string; compareUrl?: string; }
interface SourceStatus {
  sourceId: SourceId;
  state: "loading" | "fresh" | "stale" | "error";
  fetchedAt?: Instant;           // set for fresh and stale
  error?: "timeout" | "http" | "parse" | "offline";
}

interface ProviderResult {       // what one provider returns
  series: Series[];
  extremes?: Extreme[];
  sun?: SunDay[];
  fetchedAt: Instant;
}

interface ForecastSet {          // immutable; the service replaces it, never edits it
  series: Partial<Record<Quantity, Series[]>>;   // segments sorted by start, non-overlapping
  extremes: Extreme[];           // sorted by t
  sun: SunDay[];
  status: Record<SourceId, SourceStatus>;
}
```

Why a regular grid rather than `{t, value}[]`: both APIs already return fixed steps, lookup is
one division instead of a search, the JSON is about half the size, and the cursor drag does
no allocation.

Why `Series[]` segments per quantity: Open-Meteo gives one 16-day segment, and tides arrive one
file per day. `valueAt` picks the segment containing `t` (at most 16, scanned in order).

### 3.3 Values at the cursor (`model/interp.js`)

```js
valueAt(set: ForecastSet, q: Quantity, t: Instant): number | null
seriesAt(series: Series, t: Instant): number | null
nextExtreme(set: ForecastSet, t: Instant): Extreme | null     // first extreme with e.t > t
trendAt(set: ForecastSet, q: Quantity, t: Instant): "rising" | "falling" | null  // sign of the next step's change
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
  "values": [5.12, 5.48, "… 96 values (92 or 100 on DST days)"],
  "extremes": [
    { "t": 1798727280000, "value": 8.06, "type": "high" },
    { "t": 1798751580000, "value": 1.31, "type": "low" },
    { "t": 1798772640000, "value": 5.84, "type": "high" }
  ]
}
```

`localStorage["biacwater:v1:open-meteo"]` — `{ "v": 1, "result": ProviderResult }`. `fetchedAt`
inside the result decides its state: under 30 min `fresh`, 30 min – 24 h `stale`, older or
unreadable → ignored. Bumping `v` retires old entries.

---

## 4. Data service

### 4.1 Provider interface

```ts
interface Provider {
  source: Source;
  quantities: Quantity[];        // what it can supply
  load(days: DayKey[], ctx: { signal: AbortSignal; now: Instant }): Promise<ProviderResult>;
}
```

Each provider is two parts: a thin `load` (builds the URL, calls `fetch`) and a pure
`parse(raw, ctx) → ProviderResult` that tests run on saved fixtures.

| Provider | Runs | One request covers | Notes |
|---|---|---|---|
| `OpenMeteoProvider` | browser | all 16 days, all weather quantities, sun times | `forecast_days=16`, `minutely_15`, `hourly`, `daily`, `timeformat=unixtime`, kn/°F/inch |
| `TideFileProvider` | browser | one day per file; loads several in parallel | same origin; long `Cache-Control` |
| `NoaaTideProvider` | build | 13 months, 15-min + high/low | `time_zone=gmt`, `datum=MLLW`, `interval=15` and `hilo` |

### 4.2 `WeatherService`

```ts
createWeatherService({ providers, cache, fetch, now, timeoutMs = 5000 }): {
  load(days: DayKey[], onUpdate: (set: ForecastSet) => void): Promise<ForecastSet>;
  ensure(day: DayKey, onUpdate): Promise<ForecastSet>;   // date change: only providers not covering `day`
  prefetch(days: DayKey[]): void;                        // idle-time tide files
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

### 5.1 State and actions (`viewmodel/store.js`, `viewmodel/actions.js`)

```ts
interface AppState {
  day: DayKey;          // the selected day
  cursor: Instant;      // always on a step of `day`
  followNow: boolean;   // cursor tracks the clock (only when day is today)
}
```

Store: `createStore(initial)` → `{ get, set(next), subscribe(fn) → unsubscribe }`, about 20 lines.

Actions are pure `(state, …) → state`:

| Action | Rule |
|---|---|
| `init(now)` | today, `snap(now)`, `followNow: true` |
| `selectDay(s, day, now)` | clamp to today…+15; today → like `init`; other days keep the same wall-clock time (7:00 AM stays 7:00 AM), nearest step on DST days; `followNow: false` |
| `moveCursor(s, t)` | `snap(t)` within `day`; `followNow: false` |
| `stepCursor(s, n)` | ± n steps, clamped to the day (keyboard) |
| `goNow(s, now)` | same as `init` |
| `tick(s, now)` | every 60 s; if `followNow`, move to `snap(now)` and roll `day` at midnight |

Invariant checked by tests: `dayKeyOf(cursor) === day` and `cursor ∈ daySteps(day)`.

### 5.2 View models

```ts
interface HeroMetricVM {
  id: string;                       // "tide", "wind", …
  label: string;                    // "Tide"
  value: string;                    // "4.2"  ("—" when missing)
  unit: string;                     // "ft"
  detail?: string;                  // "Next low 12:38 AM · 2.2 ft"
  trend?: "rising" | "falling";
  dirDeg?: number;                  // wind arrow rotation
  status: "ok" | "stale" | "error" | "loading";
  asOf?: string;                    // "as of 7:42 AM" when stale
  sourceUrl: string;
}

interface CursorVM { t: Instant; label: string; isNow: boolean; index: number; count: number; ariaValueText: string; }
interface DayVM    { day: DayKey; label: string; isToday: boolean; min: DayKey; max: DayKey; prev?: DayKey; next?: DayKey; }

interface ChartVM {                  // drawing units: x 0–1000 across the day, y 0–100 top to bottom
  id: string;
  paths: { d: string; role: "line" | "area" | "bars" | "gust" }[];
  marks: { x: number; y: number; label: string; type: "high" | "low" }[];
  nightBands: { x0: number; x1: number }[];
  xTicks: { x: number; label: string }[];   // 12a 6a 12p 6p
  yTicks: { y: number; label: string }[];
  arrows?: { x: number; deg: number }[];    // wind direction, every 3 h
}

interface RowVM    { icon: "high" | "low"; time: string; value: string; }   // daily tides table
interface SourceVM { name: string; url: string; compareUrl?: string; status: string; }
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
selectDay(state, now): DayVM
selectCursor(state, set): CursorVM
selectHeroMetrics(state, set, ids?: string[]): HeroMetricVM[]   // ids picks a subset for a container
selectChart(chartId, state, set): ChartVM                      // depends on day + set, NOT cursor
selectCursorX(state): number                                   // 0–1000; the only thing a drag changes
selectTideRows(state, set): RowVM[]
selectSources(set): SourceVM[]
```

Drag cost: `selectChart` results are reused while only `cursor` changes; a drag step recomputes
`selectCursorX` + `selectHeroMetrics` (a few index calculations), batched per animation frame.

### 5.4 Registry (`model/metrics.js`) — the one place a metric is described

```js
export const heroMetrics = [
  { id: "tide", label: "tide", quantity: "tideHeight", decimals: 1,
    trend: true, detail: "nextExtreme" },
  { id: "wind", label: "wind", quantity: "windSpeed", decimals: 0,
    detail: ["windGust", "windDir"] },
  { id: "temp", label: "air", quantity: "airTemp", decimals: 0 },
];
export const charts = [
  { id: "tide", quantities: ["tideHeight"], style: "area", marks: "extremes", night: true },
  { id: "wind", quantities: ["windSpeed", "windGust"], style: "bars", arrows: "windDir" },
];
```

`label` is a key into `viewmodel/copy.js`; tests read the same keys.

---

## 6. View layer (shape fixed; the look is open)

- Liquid components render the static skeleton with slots: `hero-metric.liquid`
  (`data-hero="tide"`), `chart.liquid` (`data-chart="tide"`), `date-bar.liquid`, `cursor.liquid`.
- `render*(el, vm)` functions are idempotent and write only text, attributes and SVG `d`.
- Containers (summary card, phone strip, desktop cursor card) are lists of `hero-metric`
  slots with `data-ids="tide,wind,gust"`; which metrics and in what order is markup, not code.
- The cursor is a native range input (`min 0`, `max count−1`, `aria-valuetext`) layered with
  pointer drag on the charts; both call `moveCursor` / `stepCursor`.

What the final layout looks like is in [PLAN: Next](../PLAN.md#next).

---

## 7. Extending

| Change | Touch | Don't touch |
|---|---|---|
| New quantity from Open-Meteo (UV, visibility) | `Quantity` + unit in `types.js`; one mapping line + fixture in `open-meteo.js`; registry entry; copy key | service, store, selectors, views |
| New source (e.g. NWS as backup) | new provider file + fixture; add to `providers` in `app.js`; service picks the first provider that lists a quantity, the next one on error | model, view models, views |
| "Measured now" from NOAA | `NoaaObservedProvider` returning a 1-point `Series` per quantity + `kind: "observed"` on `Series` | selectors only add a detail line |
| °C switch | `format.js` + a `units` field in `AppState` | model, service |
| Go/no-go verdict | one selector `selectVerdict(state, set, thresholds)` | everything else |

---

## 8. Contract tests (names are the contract; bodies come with each commit)

- `time: dayStart is Pacific midnight in winter and summer`
- `time: 2027-03-14 has 92 steps, 2027-11-07 has 100`
- `time: formatClock labels the repeated 1 AM hour PDT then PST`
- `interp: linear, circular (350→10 passes 0), nearest, bucketEnding, null neighbour`
- `open-meteo: fixture parses to 1536 wind, 384 hourly, 16 sun days; instants ×1000`
- `noaa: fixture parses to 96 values/day and matches the day's high/low`
- `tide file: schema v1; today → +15 plus 60 days exist`
- `service: fresh cache skips fetch; stale paints then refetches; timeout → error; failure keeps stale`
- `actions: selectDay keeps wall-clock time; clamps to +15; tick rolls midnight when followNow`
- `selectors: hero metrics at 3:15 PM on the fixture equal the expected strings`
- `layers: no import crosses the layer table`
