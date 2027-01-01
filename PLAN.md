# Plan

Status is rewritten in place. **Decisions** is append-only — newest last.
What to build: [PRD](prd.md). How: [system design](docs/system-design.md).

## Now

- Sarah: visual sign-off on M4 (`npm run serve:live` → http://localhost:8080), then confirm the
  milestone before any Cloudflare deploy.

## Next

- Finalize the view layer's look (containers, order, which hero metrics each shows). Agreed so
  far: a set of hero-metric components, each rendered from one `HeroMetricVM`.
- Replace the placeholder palette in `tokens.css` and verify contrast pairs in
  `docs/design-system.md`; replace `wk-wordmark.liquid`.
- Deploy to Cloudflare Pages (`biacwater.pages.dev`) + monthly scheduled rebuild.
- Sarah reviews the parsing commits (`parseOpenMeteo`, `parseNoaa`): each must produce the agreed
  `Forecast` objects ([system design: Types](docs/system-design.md#33-types-modeltypests)) and be
  tested on a fixture saved from the real API response.
- Design-system checks in the gate from milestone 1 ([design system: Checks](docs/design-system.md#checks-in-npm-run-gate));
  `/components/` fixture page once the first two components exist.
- Next-tide detail: show the date when the next tide is outside the selected day
  ([design system: Time](docs/design-system.md#5-time)).
- **In progress 2026-12-31 (moved up, Sarah) — Day summary + a one-line daily summary under each chart** above the summary card, for the selected day, computed from data
  already loaded (one request per visit): total rain (sum of hourly), high/low temp, sky = most severe
  condition of the day (Open-Meteo's daily rule), wind range (min–max of 15-min speeds) + max gust,
  humidity range (daytime). Needs **humidity as a new metric** (hourly `relative_humidity_2m`, %,
  [system design §7](docs/system-design.md#7-extending)), a `DaySummaryVM` + `selectDaySummary`,
  a DaySummary component with fixtures and a [§12](docs/design-system.md#12-components) row.
  One helper + two reviewers.
- From the M4 reviews (deferred): one Retry + source link per card, not per metric/table; refetch when
  a tab becomes visible again; wind chart text alternative; a test that every `data-ids` list in the
  markup parses; browser check needs live Open-Meteo for the charts (fails offline — stub it or
  report network separately); source lookup duplicated in time-chart.ts and hero-metric.ts.
- Dev server: a batch changing `src/app` and a template rebuilt app.js but not index.html, so the
  page hung on "Loading…" (script threw on a missing element). Make watch mode re-render templates on
  `src/app` changes, and show an error instead of hanging when markup and script disagree.
- `serve:live` falls back to the last good NOAA download (local cache, with a warning) when NOAA is
  down (2026-12-31 ~23:40: NOAA 504s on every request). Deploy builds still fail rather than ship
  stale or partial tides.
- Sarah's visual sign-off on M4: mark labels on phones, arrows vs tall gusts, slider vs chart x axes,
  hover-card size, night shading and colours in both themes.
- Footer credits: each data source by name with a link (NOAA Tides & Currents, Open-Meteo —
  its CC BY 4.0 licence asks for attribution), and "Built with Claude".
- Measure against [PRD: Performance targets](prd.md#performance-targets-measure-then-re-evaluate-not-a-blocker).

## Later

- **Units toggle (US ↔ metric)**: convert on display, no second request (one call per visit). Toggle
  beside the theme toggle, remembered in the browser, US by default. °F↔°C, in↔mm, ft↔m; wind stays
  knots (or a separate kt / km/h / m/s choice: decide first). Chart ranges and fit steps per unit.
  One helper lane (~100k) + reviews.

- P1 cards: temperature, precipitation, sunrise/sunset, sky.
- Multi-day views (3d / 7d / 14d) and custom start/end times: the range model already supports
  them ([system design: End to end](docs/system-design.md#26-end-to-end-page-opened-thu-dec-31-at-315-pm)).
- Wind bars coloured by knot bands, with a legend.
- See [PRD: Later](prd.md#requirements).

## Known test failures

None.

## Done

- Original PRD committed; PRD v2 written.
- Scaffolded from web-kit 0.1.0 starter.
- 2026-12-31 · M1 toolchain, gates (fast in the pre-commit hook; full adds build, serve smoke,
  headless browser check, 50 KB budget), model contracts, time.ts, tokens.
- 2026-12-31 · M2 build-time tide day files (NOAA, 13 months); M3 Open-Meteo parser, lookups,
  WeatherService + cache, store/actions/selectors/view models.
- 2026-12-31 · M4 page: date bar, summary card, tide table, tide and wind charts (uPlot), shared
  cursor + hover card, footer credits. JS+CSS 42.5 KB gz. Every batch reviewed (design + engineering).

## Decisions

- 2026-12-31 · Scaffolded from web-kit 0.1.0 starter: 11ty 3 + Liquid,
  web-kit header and theme toggle, gate scripts.
- 2026-12-31 · Data from public APIs only: NOAA CO-OPS 9414523 (tides) and Open-Meteo
  (weather). freetides/Windfinder are compare links; Windfinder has no public API and
  blocks `/api/`. Open-Meteo marine tides rejected: 3 km grid, MSL datum, no exact high/low times.
- 2026-12-31 · Tides fetched at build time (one NOAA call returns a year at 15-min steps), so
  each visit makes one live call. Checked: Open-Meteo 0.17–0.20 s / 11 KB; both APIs send
  `access-control-allow-origin: *`, so no Worker.
- 2026-12-31 · Numbers only, no go/no-go verdict. Knots, feet MLLW, °F (°C later). Pacific time.
  Today → +16 days. Cursor in 15-min steps across the whole day.
- 2026-12-31 · Performance targets are measured, then re-evaluated; they do not block.
- 2026-12-31 · Host at `biacwater.pages.dev` ($0). No custom domain.
- 2026-12-31 · Date range is today → +15, not +16: Open-Meteo rejects `forecast_days` > 16
  (checked). PRD fixed in the first build commit.
- 2026-12-31 · Commits use the GitHub noreply address; the 5 local commits were rewritten
  before any push.
- 2026-12-31 · Cursor moves on click/drag, stays when the pointer leaves, tracks the clock
  only while "Now" is on. Phone: one pinned strip (date + tide, wind, gusts), revisit in testing.
- 2026-12-31 · Monthly rebuild: Cloudflare Worker cron → Pages deploy hook. System font.
  Stale forecast shown, labelled, for up to 24 h.
- 2026-12-31 · All times are epoch-ms instants; Pacific only when formatting. Data is
  regular-grid `Series` per quantity ([system design](docs/system-design.md)).
- 2026-12-31 · Strict TypeScript (bundled by esbuild; Node 24 runs tests as .ts). Units,
  quantities, trends, states and sources are `as const` registries with derived types; no bare
  strings or TS `enum` ([system design: Enums](docs/system-design.md#31-enums-one-registry-per-idea-types-derived-from-it)).
- 2026-12-31 · Cursor moves by the minute (replaces 15-min steps). `time.ts` is 7 functions
  with no step grid; the selected day is derived from the cursor ([system design: Time](docs/system-design.md#2-time-model)).
- 2026-12-31 · Every query carries an explicit `TimeRange` built once by `dayRange(startDay, days)`
  from what the user picked; `addDays`/`dayBounds` dropped. State stores the selection, not the range.
- 2026-12-31 · Data model: one `ForecastTypes` registry (11 types) + `Forecast {type, time, value,
  unit, source}`; number and category kinds. Sky and daylight are categories; sunrise/sunset are
  `daylight` changing to day/night. Precipitation split into chance and amount. High/low tides use
  NOAA's published times. Trend, next tide and minute values are calculated, not stored.
- 2026-12-31 · Wind shows as three hero metrics (speed, gusts, direction). Hero view models carry
  formatted text. Tide 1 decimal. Wind arrow points downwind.
- 2026-12-31 · Charts drawn with uPlot (23 KB gz; Chart.js measured 64 KB, over budget alone).
- 2026-12-31 · Design system holds data-presentation rules (numbers, states, time, chart anatomy,
  colour) and the gate checks that enforce them.
- 2026-12-31 · Tide day files hold finished `Forecast` objects (the build converts once; the browser
  only checks the version). ~150 B more per day gzipped.
- 2026-12-31 · Precipitation amount is its own hero metric. One wind colour (knot bands Later).
  `HeroMetricVM` drops `forecast`: views get formatted text only.
- 2026-12-31 · No Cloudflare deploy until Sarah confirms the milestone (one skeleton deploy went out
  before this rule). Pushing reviewed commits to GitHub continues: with no Git integration it deploys nothing.
- 2026-12-31 · Doc conflicts settled (Sarah: "all"): sky uses hour-ending (PRD updated); chart y range
  fixed, widened only past it; marks "High · 5:46 PM · 6.2 ft"; dates shown only for times outside the
  selected day; "No forecast for this date" (empty day) / "…for this time" (one value).
- 2026-12-31 · Gate 2 = two reviewers per batch: design (design system + PRD UI) and engineering
  (system design + PRD function + code quality). Findings fixed forward.
- 2026-12-31 · View layer first draft approved: date bar → summary hero card (tide+trend+next, wind,
  gusts, direction, temperature, sky) → tide card (chart + table) → wind card → temperature, rain (P1)
  → footer (credits, "Built with Claude", MLLW). One cursor across charts; grid when wide.
- 2026-12-31 · Overnight token cap: M4 only, 2 helpers + 2 reviewers, hard stop ~6 AM; Sarah uses
  Claude from 9 AM.
- 2026-12-31 · Sarah asked to deploy: M4 + her UI feedback live at biacwater.pages.dev (commit 18d14f1,
  live NOAA build, 396 tide days, browser check ok). Its latest UI commits hadn't had Gate 2 yet.
- 2027-01-01 · Cheaper reviews (Sarah: all five): `reviewer` agent with read-only tools; diffs without
  tests/fixtures; gate-enforced checks not re-checked; < ~150 lines → one reviewer with both lenses;
  8 calls, ≤ 10-line reports. Measure on the next batch (tonight's: 53–87k each).
- 2027-01-01 · Sarah's mobile feedback: summary title "Conditions at [time]"; a hover card on every
  chart while scrubbing; phone summary three across with smaller values; about link on the header row;
  date bar one row on phones (text label read out only). Local web-kit edit in `wk-header.css`.
- 2027-01-01 · Sarah: a 3-hour table (4a–9p; Time · Tide · Wind · Temp · Weather; values at the hour +
  max gust) replaces the "Conditions at" card; hover cards open at now on load; Daily summary moves below
  the charts for now (she may want it elsewhere); horizontal scroll allowed as a fallback (data-table
  exception). Update line uses only what one request gives: fetch time, cache refresh, "Open-Meteo (best
  match)" — no model name until verified, no second request. PRD P0 4 and success 2 updated.
- 2027-01-01 · Gate 2 on the batch since the first deploy (design 56k, engineering 63k tokens; before:
  53–87k): 2 blockers (humidity slot missing; v1 cache hid new types) + 7 should-fix, all fixed forward.
  Deferred: remove `selectHeroMetrics` (no app caller since the table replaced the summary card).
  Sarah: no source list in the summary cards; the table's update line links Open-Meteo and NOAA; the
  Daily summary has no source link for now (PRD success 4 met by charts + table).
- 2027-01-01 · Deployed after Gate 2 passed (Sarah: "deploy once reviews pass"): 3-hour table, humidity chart, day summary, review fixes (commit 95bf004, live NOAA build, 396 tide days, browser check ok).
- 2027-01-01 · Deployed at Sarah's request (commit 6ad0e2d): summary order, table header links, tighter cells. 37-line change, Gate 1 only.
