Saved API responses for parser tests; never fetched by tests.

| File | Request |
|---|---|
| `open-meteo-2026-12-31.json` | the Open-Meteo URL in [system design §4.1](../../docs/system-design.md#41-provider-interface), fetched 2026-12-31 ~10 PM PST |
| `noaa-15min-2026-12-31.json` | NOAA 9414523 predictions, `interval=15`, `time_zone=gmt`, 2026-12-31 08:00 → 2027-01-02 08:00 UTC |
| `noaa-15min-2027-11-07.json` | same, `interval=15`, 2027-11-07 07:00 → 2027-11-08 08:00 UTC (the 25-hour fall-back day: 101 readings) |
