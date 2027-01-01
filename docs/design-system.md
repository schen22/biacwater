# The design system

How BIAC Water shows forecast data: the rules every component follows, the components, and the
checks that hold code to them. Data and view models: [system design](system-design.md).
`src/assets/css/tokens.css` is the source of truth for values; where this page disagrees, the
tokens file wins and this page gets corrected.

**Rule for agents:** new UI = a view model + a component + fixtures for every state + a row in
§12. Reuse a component before adding one. If a value isn't a token, it doesn't go in CSS.

## 1. Principles

- Numbers, not verdicts: show the conditions; people decide whether to row.
- Phone first; the same components stack on phones and form a grid when wider.
- Views format nothing: every string on screen comes from a view model, built by `format.ts`,
  `time.ts` and `copy.ts` ([system design: View models](system-design.md#52-view-models-display-ready-views-format-nothing)).

## 2. Numbers and units

- Decimals come only from `ForecastTypes` (tide 1, wind 0, °F 0, precipitation amount 2, chance 0).
- Digits use `font-variant-numeric: tabular-nums` so values don't jiggle while dragging.
- Unit after the value, smaller, separated by a thin space ("2.9 ft", "5 kt"); no space before
  "°" or "%" ("55°F", "40%").
- Real minus sign ("−0.4 ft"); never "−0.0" (round to 0 first).
- The tide datum is stated once per page ("heights above MLLW"), not on every number.

## 3. Direction

- Text is the compass point the wind comes *from* ("E"), the usual way to say wind direction.
- The arrow points the way the wind *blows* (downwind): rotation = degrees + 180.

## 4. States (every data view model carries one `Status`)

| State | Shows |
|---|---|
| loading | the layout at full size with a placeholder value; nothing jumps when data lands |
| fresh | the value |
| stale | the value + "as of 7:42 AM" in the `stale` colour |
| error | "—" + "Couldn't load forecast" + Retry + source link (with cached data the state is stale, not error) |
| missing (`null`) | "—" with the reason on hover/focus ("No forecast for this time") |

## 5. Time

- Pacific always, through `formatTime` only: "4:12 PM" (clock), "Thu, Dec 31" (day),
  "Wed, Dec 30 · 4:12 PM" (full).
- Chart axes: "12a 3a 6a 9a 12p 3p 6p 9p".
- Any time outside the selected day shows its date too ("Next high Fri, Jan 1 · 7:04 AM");
  times inside it don't, since the date bar already says which day it is.
- On the fall-back DST day, the repeated hour says PDT / PST.

## 6. Chart anatomy (one `TimeChart` component, drawn with uPlot)

- Title with unit ("Tide · ft", "Wind · kt").
- x axis: the selected `timeRange`, ticks every 3 wall-clock hours.
- y range: tide and wind fixed per chart (tide includes 0), widened only when the data goes past it,
  so days compare at a glance. Temperature and rain fit the day instead (their variance is small):
  padded, on round steps, at least 10 °F / 0.1 in tall; rain starts at 0.
- High/low marks are dots only; the tides table under the chart gives their times and heights.
- Night shaded from `daylight`; "now" is a thin solid line, the cursor a dashed line.
- Missing data is a gap, never a line drawn across it.
- Styles: `area` (tide), `bars` (wind, precipitation), `line` (gusts, temperature, humidity).

## 7. Cursor and hover card

- One time for the whole page; all charts share the cursor.
- Hover cards: one per chart, open at now on load and moving with the cursor; each shows the time and
  that chart's values only (no trend or next tide), on a see-through `--surface-glass` so the chart
  stays visible. Escape, a click outside the charts or a date change closes them; scrubbing reopens.
- The card flips to the left of the cursor near the right edge.
- Keys: ←/→ 1 minute, PageUp/PageDown 1 hour, Home/End the edges of `timeRange`.

## 8. Colour

- Semantic tokens only: `--ink`, `--muted`, `--surface`, `--line`, `--accent`, one per forecast
  type shown in a chart (`--c-tide`, `--c-wind`, `--c-gust`, `--c-temp`, `--c-precip`, `--c-humidity`), plus
  `--stale`, `--error`, `--night`.
- Wind bars use the one `--c-wind` colour (knot-band colours are Later).
- Colour is never the only signal: every coloured value also has its number, label, shape or dash.

## 9. Contrast (verified by a test, both themes)

| Pair | Needs |
|---|---|
| text tokens on surface | 4.5 |
| chart lines, marks, focus ring on surface | 3.0 |
| gridlines | decorative, exempt |

The test reads `tokens.css`, computes each pair in light and dark, and fails below the minimum.

## 10. Access

- Touch targets at least 44 px.
- Charts keep vertical scrolling working (`touch-action: pan-y`).
- The range input is the keyboard and screen-reader path; the tides table is the text version of
  the tide chart.
- No live announcements while dragging; respect `prefers-reduced-motion`.

## 11. Type, space, layout

- System font stack; weights 400 and 600 only.
- Type scale: `--text-xs` axis labels · `--text-s` detail and notes · `--text-m` body ·
  `--text-l` card titles (`h2`) · `--text-xl` hero numbers. One `h1` per page.
- Space: `--space-xs` inside a component · `--space-s` one thing · `--space-m` related but separate ·
  `--space-l` sections.
- `--page-max` ~72rem; card grid `repeat(auto-fit, minmax(20rem, 1fr))`; one `--radius`, one `--shadow`.

## 12. Components

| Component | Input | Generic? | States |
|---|---|---|---|
| HeroMetric | `HeroMetricVM` | yes: the hover cards are lists of it | all of §4 |
| TimeChart | `ChartVM` | yes: series styles, marks, night, cursor | all of §4 |
| HoverCard | `CursorVM` | yes | rows carry their own states |
| DateBar | `SelectionVM` | specific | prev/next disabled at the ends |
| DataTable | `TableVM` | yes: daily tides | all of §4 |
| SourceList | `SourceVM[]` | specific: under each chart, its data source + Compare | per source |
| DayTable | `DayTableVM` | specific: the selected day every 3 hours (4a–9p): Time · Tide · Wind · Temp · Weather (headers link to their charts), current row marked, update line; scrolls sideways past its width with Time pinned | all of §4 |
| DaySummary | `DaySummaryVM` | specific: the selected day's rain total, high/low, feels-like high/low, wind range, daytime humidity range, sunrise/sunset, rain total; under the 3-hour table | all of §4 |
| StatusNote | `Status` | yes, used inside the others | stale, error |
| Header, ThemeToggle | — | from web-kit | — |

Adding a component: its view model in the system design, `components/<name>.liquid` +
`view/<name>.ts`, fixtures for every state, a row here. The `/components/` page (built from the same
fixtures, unlinked and `noindex`) shows every component in every state in both themes, starting
once the first two components exist.

## Checks (in `npm run gate`)

1. The compiler requires fixtures for every component in every state (`Record<LoadState, …>`).
2. Views import only view models, copy and DOM helpers.
3. No colour values (hex, rgb, hsl, named) or font sizes outside `tokens.css`.
4. `toFixed`, `Intl.`, `toLocale*` and `Date` getters only in `format.ts` and `time.ts`.
5. Contrast pairs (§9) in both themes; both dark-theme blocks in `tokens.css` match.
6. Every fixture renders with its status text, "—" when missing, and never "NaN" or "undefined".
7. JS + CSS ≤ 50 KB gzipped.
8. The §12 table lists exactly the component files.

## Files — one job each

`tokens.css` values · `base.css` elements · `components/wk-*.css` web-kit components ·
`components/<name>.css` this site's components.
