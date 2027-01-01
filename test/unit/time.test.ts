import { test } from "node:test";
import assert from "node:assert/strict";
import { dayRange, dayKeyOf, onDay, toMinute, formatTime, fromUnixSeconds, fromUtcText, toUtcText, parseDayKey, asInstant, MINUTE } from "../../src/app/model/time.ts";
import type { DayKey } from "../../src/app/model/types.ts";

const day = (s: string) => parseDayKey(s) as DayKey;
const H = 3_600_000;

test("time: dayRange(day, 1).start is Pacific midnight in winter and summer", () => {
  assert.equal(dayRange(day("2026-12-31"), 1).start, Date.UTC(2026, 11, 31, 8)); // PST = UTC-8
  assert.equal(dayRange(day("2027-07-04"), 1).start, Date.UTC(2027, 6, 4, 7));   // PDT = UTC-7
  assert.equal(dayRange(day("2026-12-31"), 1).start, fromUnixSeconds(1798704000)); // Open-Meteo's first slot
});

test("time: dayRange lasts 23 h on 2027-03-14, 25 h on 2027-11-07, 71 h for 3 days from 2027-03-13, 384 h for 16 days", () => {
  const hours = (d: string, n: number) => { const r = dayRange(day(d), n); return (r.end - r.start) / H; };
  assert.equal(hours("2027-03-14", 1), 23);
  assert.equal(hours("2027-11-07", 1), 25);
  assert.equal(hours("2027-03-13", 3), 71);
  assert.equal(hours("2026-12-31", 16), 384);
  assert.equal(hours("2026-12-31", 1), 24);
});

test("time: dayKeyOf is the Pacific day, including just before midnight and across DST", () => {
  const r = dayRange(day("2026-12-31"), 1);
  assert.equal(dayKeyOf(r.start), "2026-12-31");
  assert.equal(dayKeyOf(asInstant(r.end - 1)), "2026-12-31");
  assert.equal(dayKeyOf(r.end), "2027-01-01");
  const f = dayRange(day("2027-11-07"), 1);
  assert.equal(dayKeyOf(asInstant(f.end - 1)), "2027-11-07");
});

test("time: onDay maps a skipped 2:30 AM to 3:30 AM; keeps 7:00 AM across DST", () => {
  const twoThirty = asInstant(dayRange(day("2027-03-13"), 1).start + 2.5 * H);
  assert.equal(formatTime(onDay(twoThirty, day("2027-03-14")), "clock"), "3:30 AM");
  const seven = asInstant(dayRange(day("2027-03-13"), 1).start + 7 * H);
  assert.equal(formatTime(onDay(seven, day("2027-03-14")), "clock"), "7:00 AM");
  assert.equal(formatTime(onDay(seven, day("2027-11-07")), "clock"), "7:00 AM");
});

test("time: formatTime labels the repeated 1 AM hour PDT then PST", () => {
  const start = dayRange(day("2027-11-07"), 1).start;
  assert.equal(formatTime(asInstant(start + 1.5 * H), "clock"), "1:30 AM PDT");
  assert.equal(formatTime(asInstant(start + 2.5 * H), "clock"), "1:30 AM PST");
  assert.equal(formatTime(asInstant(start + 4 * H), "clock"), "3:00 AM");
});

test("time: formatTime styles clock, day, full, tick", () => {
  const t = asInstant(dayRange(day("2026-12-30"), 1).start + 16 * H + 12 * MINUTE);
  assert.equal(formatTime(t, "clock"), "4:12 PM");
  assert.equal(formatTime(t, "day"), "Wed, Dec 30");
  assert.equal(formatTime(t, "full"), "Wed, Dec 30 · 4:12 PM");
  assert.equal(formatTime(asInstant(dayRange(day("2026-12-30"), 1).start), "tick"), "12a");
  assert.equal(formatTime(asInstant(dayRange(day("2026-12-30"), 1).start + 15 * H), "tick"), "3p");
  assert.equal(formatTime(asInstant(dayRange(day("2026-12-30"), 1).start + 19 * 60_000), "short"), "12:19a");
  assert.equal(formatTime(asInstant(dayRange(day("2026-12-30"), 1).start + 14 * H + 5 * 60_000), "short"), "2:05p");
});

test("time: toMinute, fromUtcText, toUtcText, parseDayKey", () => {
  assert.equal(toMinute(asInstant(1798758942123)), 1798758900000);
  assert.equal(fromUtcText("2026-12-31 08:00"), Date.UTC(2026, 11, 31, 8));
  assert.equal(fromUtcText("2026-12-31T08:00"), null);
  assert.equal(fromUtcText("2027-13-45 99:99"), null);
  assert.equal(toUtcText(Date.UTC(2026, 11, 31, 8)), "2026-12-31 08:00");
  assert.equal(parseDayKey("2027-02-30"), null);
  assert.equal(parseDayKey("2027-02-28"), "2027-02-28");
});
