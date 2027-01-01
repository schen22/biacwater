# BIAC Water

Rowing conditions (tide, wind, weather) at Redwood City Wharf 5 for BIAC members.
Live at <https://biacwater.pages.dev/>. What it does and why: [PRD](prd.md).

## See the site locally

Needs Node 24 or later.

```sh
git clone git@github.com:schen22/biacwater.git && cd biacwater
npm install
npm run serve:live        # real data → http://localhost:8080
```

| Command | Tides from | Use it to |
|---|---|---|
| `npm run serve:live` | NOAA, fetched once at start (13 months, ~10 s) | see the page as it would look deployed today |
| `npm run serve` | saved samples in `test/fixtures/` (only 2026-12-31, 2027-03-14, 2027-11-07) | work on code; rebuilds instantly, no network |

Weather always comes live from Open-Meteo, in the browser. Both commands rebuild on save
and reload the page. Stop with Ctrl-C.

**Page stuck on "Loading…" or looks out of date after a pull?** Restart the server (Ctrl-C, run it
again): watch mode can rebuild the script without re-rendering the page when both change at once.

**Any earlier version:** `git switch --detach <commit>`, then `npm install && npm run serve:live`.
Come back with `git switch main`. Commits: `git log --oneline`.

**On a phone:** same Wi-Fi, open `http://<your Mac's IP>:8080` (find the IP in
System Settings → Wi-Fi → Details).

## Check before committing

```sh
npm run gate:fast   # type check + unit tests (the pre-commit hook runs this)
npm run gate        # + build, site tests, size budget
```

## Deploy

Only after a milestone is confirmed ([Decisions](PLAN.md#decisions)):

```sh
npm run build
npx wrangler pages deploy _site --project-name biacwater --branch main
```

## Docs

[Plan](PLAN.md) · [PRD](prd.md) · [System design](docs/system-design.md) ·
[Design system](docs/design-system.md) · [Agent brief](CLAUDE.md)
