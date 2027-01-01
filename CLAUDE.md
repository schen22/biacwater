# BIAC Water — agent brief

Rowing-conditions page for BIAC members (tide, wind, weather at Redwood City Wharf 5).
11ty 3 + Liquid, plain CSS, static output in `_site/`, deployed to `biacwater.pages.dev`. Rules for every
project are in `~/.claude/CLAUDE.md`; this file adds only what's specific here.

## Start here

1. Read `PLAN.md` — what's in progress, what's next, every decision so far.
   What to build: [PRD](prd.md).
2. Before any CSS work, read `docs/design-system.md`. Where it disagrees with
   `src/assets/css/tokens.css`, the tokens file wins and the doc gets corrected.

## Constraints

- Priorities, in order: performance & accessibility → maintainability → visual polish.
- $0 to run, no API keys. One live call per visit (Open-Meteo); tides are fetched at build
  time ([PRD: Data sources](prd.md#data-sources)).
- Strict TypeScript in `src/app/` (model / service / viewmodel / view + `app.ts`), bundled by
  esbuild into `assets/js/app.js`. JS + CSS shipped ≤ 50 KB gzipped (a test enforces it). Prefer CSS.
- New UI = a view model + a component + fixtures for every state + a row in
  [design system: Components](docs/design-system.md#12-components). Reuse a component first.
- `prefers-reduced-motion` respected; visible `:focus-visible`; touch targets ≥ 24px;
  every non-decorative image or SVG has alt text.
- `npm run gate` must pass before committing (known failures listed in `PLAN.md`).

## web-kit

Header and theme toggle come from `~/Documents/projects/web-kit` (files stamped
`web-kit <version>`, prefixed `wk-`). Edit them freely here; to take a newer web-kit,
follow the `web-kit` skill's "Update" steps — never overwrite local edits blindly.
Site-specific pieces: `wk-wordmark.liquid`, `wk-icon-light.liquid`, `wk-icon-dark.liquid`,
and the `--wk-*` mapping at the end of `tokens.css`.

## Working model

Small / short-cycle, standard stakes: one plan file, review at milestone ends, decisions as
one-liners in `PLAN.md`.

## Docs — one job each (don't add a file without the user's agreement)

| File | Job |
|---|---|
| `README.md` | How to run, preview and deploy the site |
| `CLAUDE.md` | Rules for any agent session (keep under ~80 lines) |
| `PLAN.md` | Now / Next / Later / Done + dated Decisions |
| `prd.md` | What to build and how success is judged |
| `docs/system-design.md` | Time, data, service and view-model contracts |
| `docs/design-system.md` | Live CSS rules |
| `.claude/skills/` | This repo's additions to the user-level `commit` / `review-gates` skills |

## End of every session

Update `PLAN.md`, then sort lessons: project-specific → **Lessons** below; applies to
every project → `~/.claude` (see `~/.claude/CLAUDE.md`).

## Lessons
- 2026-12-31 · A whole-doc reviewer of `docs/system-design.md` (~620 lines) plus two other docs cost
  64k tokens. Review the design doc by section (time, data, service, view models) at ~600 lines and up.
- 2026-12-31 · `npm run serve` broke while every gate passed: the gate only built. A path Sarah
  uses must be exercised by the gate (`scripts/serve-smoke.sh`, `scripts/browser-check.sh`).
- 2026-12-31 · Browsers: only `scripts/browser-check.sh` (headless, throwaway profile, inside the
  sandbox; Sarah approved). Helper briefs say "never launch a browser"; never puppeteer, never her profile.
- 2026-12-31 · Lane helpers ran 80–100k tokens each (cause: reading selectors/view code plus full
  gate runs per commit). Keep lanes to one component family; paste VM types instead of pointing at files.
- 2026-12-31 · Reviewers given only the system design passed code that broke the PRD and design
  system (11 findings). Every brief pastes all three docs (review-workflow skill).
