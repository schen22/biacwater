# BIAC Water — PRD (v2)

**Goal:** one page at `biacwater.pages.dev` with every condition needed to decide whether to row
at Redwood City Wharf 5, on phone and desktop. Numbers only; people decide (no verdict yet).

**Audience:** BIAC members (~150). Expected 10–100 visits/day.

## Constraints

- $0 to build, host and run. No API keys.
- Location hard-coded: NOAA CO-OPS station 9414523 "Redwood City" (37.5068, -122.2119).
- All times Pacific (`America/Los_Angeles`), whatever the viewer's zone.
- Dates: today → today + 15 days (Open-Meteo's 16-day maximum, today included).
- Units: knots, feet (MLLW), °F. Data is stored in canonical units and converted only for
  display, so a °C switch can be added later.

## Data sources

| Data | Source | When fetched |
|---|---|---|
| Tide highs/lows + 15-min curve | NOAA CO-OPS predictions API | At build time, a rolling year, one static file per day; monthly scheduled rebuild |
| Wind (speed, gusts, direction; 15-min), temperature, precipitation, sky (incl. fog), sunrise/sunset | Open-Meteo forecast API | At run time, one call per visit covering all 16 days |

freetides.com and windfinder.com are "compare" links only; the app never calls them.

## Requirements

**P0**
1. **Tide:** high/low times and heights, rising/falling, curve for the selected day.
2. **Wind:** speed, gusts, direction in knots, curve for the selected day.
3. **Date picker:** today … +15 days; defaults to today, cursor at now.
4. **Time cursor:** tap or drag across the selected day minute by minute; one vertical line
   across all graphs; each graph's hover card shows the time and its values at the cursor
   (open at now on load). A 3-hour table (4a–9p) gives the day at a glance.
5. **Metric card:** every metric uses the same component: title · hero number · source link ·
   graph. Cards stack in one column on phones and form a grid when wider.

**P1**
6. Temperature (°F).
7. Precipitation: amount + chance.
8. Sunrise/sunset; sky conditions (cloudy, sunny, fog …).

**Later** (not built until asked)
Multi-day views (3d / 7d / 14d) · custom start and end times · go/no-go verdict ·
"measured now" readings from station 9414523 · backup weather source
(NWS `api.weather.gov`) · °C switch · Windfinder-style hourly table.

### Values between data points (the cursor moves by the minute)

| Metric | Native step | At the cursor |
|---|---|---|
| Wind | 15 min | as is |
| Tide | 15 min (NOAA) | as is |
| Temperature | 1 h | linear interpolation |
| Precipitation | 1 h | the total for the hour ending at the next reading |
| Sky | 1 h | the reading for the hour ending at the next reading (as precipitation) |

## Success criteria

1. All P0 metrics on one page, readable at 360 px and at desktop width.
2. On load: today's date, cursor at the current minute, each graph's values for that moment.
3. Changing date or cursor updates every card in step.
4. Every card links to its source for fact-checking.
5. Deployed at `biacwater.pages.dev`, $0 running cost.

### Performance targets (measure, then re-evaluate; not a blocker)

| Target | Budget |
|---|---|
| Table and charts visible, phone on 4G, first visit (p75) | ≤ 1.5 s |
| All graphs drawn | ≤ 2.5 s |
| Date change | ≤ 100 ms (all data already loaded) |
| Cursor drag | 60 fps, no network |
| JS + CSS shipped, gzipped | ≤ 50 KB |
| Lighthouse mobile performance | ≥ 90 |

## Failure conditions

- A source fails or takes more than 5 s → only that card shows an error, a source link and a
  retry. The other cards still work.
- Open-Meteo down but a previous response is cached in the browser → show it, labelled
  "as of <time>".
- No data for a date → "No forecast for this date"; for one time → "—" with "No forecast for this
  time" on hover/focus. Never a stale number.
