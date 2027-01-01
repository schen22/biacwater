Saved API responses for parser tests; never fetched by tests.

| File | Request |
|---|---|
| `open-meteo-2026-12-31.json` | the Open-Meteo URL in [system design §4.1](../../docs/system-design.md#41-provider-interface), fetched 2026-12-31 ~11:58 PM PST (with `relative_humidity_2m`) |
| `noaa-15min-2026-12-31.json` | NOAA 9414523 predictions, `interval=15`, `time_zone=gmt`, 2026-12-31 08:00 → 2027-01-02 08:00 UTC |
| `noaa-15min-2027-11-07.json` | same, `interval=15`, 2027-11-07 07:00 → 2027-11-08 08:00 UTC (the 25-hour fall-back day: 101 readings) |
| `noaa-hilo-2026-12-31.json` | same, `interval=hilo` (published high and low times), 2026-12-31 08:00 → 2027-01-02 08:00 UTC |
| `noaa-15min-2027-03-14.json` | same, `interval=15`, 2027-03-14 08:00 → 2027-03-15 07:00 UTC (the 23-hour spring-forward day: 93 readings) |
