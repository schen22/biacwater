// The only file that knows about Pacific time (docs/system-design.md §2.3).
import type { TimeStyle } from "./enums.ts";
import type { DayKey, Instant, TimeRange } from "./types.ts";

export const TZ = "America/Los_Angeles";
export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ---- constructors (the only way to make the branded types) ----
export const asInstant = (ms: number): Instant => ms as Instant;
export const fromUnixSeconds = (s: number): Instant => (s * 1000) as Instant;
/** "2026-12-31 08:00" in UTC (NOAA with time_zone=gmt) → Instant; null if malformed. */
export function fromUtcText(text: string): Instant | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const t = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(t);
  const same = back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d && back.getUTCHours() === h && back.getUTCMinutes() === mi;
  return same ? (t as Instant) : null;
}
/** Instant → "2026-12-31 08:00" in UTC, the inverse of fromUtcText (NOAA request dates). */
export const toUtcText = (t: number): string => new Date(t).toISOString().slice(0, 16).replace("T", " ");
/** Validates "YYYY-MM-DD" (e.g. a date-picker value). */
export function parseDayKey(text: string): DayKey | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d ? (text as DayKey) : null;
}

// ---- Pacific wall clock ----
const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
interface Wall { y: number; mo: number; d: number; h: number; mi: number }
function wallOf(t: number): Wall {
  const p: Record<string, string> = {};
  for (const x of partsFmt.formatToParts(t)) p[x.type] = x.value;
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute) };
}
/** Pacific wall-clock time of `t`, written as if it were UTC (for offset arithmetic). */
const wallAsUtc = (t: number): number => { const w = wallOf(t); return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi); };
const offsetAt = (t: number): number => wallAsUtc(t) - t;

/** Pacific wall clock → instant. Hours may exceed 23 (rolls over days). A skipped time (spring
 *  forward) lands an hour later; a repeated time (fall back) takes the first occurrence. */
function at(day: DayKey, hour = 0, minute = 0): Instant {
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  const w = Date.UTC(y, mo - 1, d, hour, minute);
  const before = offsetAt(w - DAY);
  const candidates = [before, offsetAt(w + DAY)].map((o) => w - o).filter((t) => wallAsUtc(t) === w);
  return (candidates.length ? Math.min(...candidates) : w - before) as Instant;
}

// ---- public API ----
/** The user's pick → {start, end}; the only place days become instants. */
export function dayRange(startDay: DayKey, days: number): TimeRange {
  return { start: at(startDay, 0, 0), end: at(startDay, 24 * days, 0) };
}

export function dayKeyOf(t: Instant): DayKey {
  const w = wallOf(t);
  return `${w.y}-${String(w.mo).padStart(2, "0")}-${String(w.d).padStart(2, "0")}` as DayKey;
}

/** The same wall-clock time on another day (4:12 PM stays 4:12 PM). */
export function onDay(t: Instant, day: DayKey): Instant {
  const w = wallOf(t);
  return at(day, w.h, w.mi);
}

export const toMinute = (t: Instant): Instant => (Math.floor(t / MINUTE) * MINUTE) as Instant;

const clockFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const zoneFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "short" });

function clock(t: Instant): string {
  const text = clockFmt.format(t);
  // On the fall-back day the same clock time happens twice: say which.
  const repeated = clockFmt.format(t - HOUR) === text || clockFmt.format(t + HOUR) === text;
  if (!repeated) return text;
  const zone = zoneFmt.formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${text} ${zone}`;
}

/** The only formatter. clock "4:12 PM" · day "Thu, Dec 31" · full "Wed, Dec 30 · 4:12 PM" · tick "12a", "3p". */
export function formatTime(t: Instant, style: TimeStyle): string {
  switch (style) {
    case "clock": return clock(t);
    case "day": return dayFmt.format(t);
    case "full": return `${dayFmt.format(t)} · ${clock(t)}`;
    case "tick": {
      const h = wallOf(t).h;
      return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;
    }
    case "short": {
      // "7:09a": the tick style with minutes, for tight table cells.
      const { h, mi } = wallOf(t);
      return `${h % 12 === 0 ? 12 : h % 12}:${String(mi).padStart(2, "0")}${h < 12 ? "a" : "p"}`;
    }
  }
}

/** Pacific hour of day (0–23), for chart tick selection. */
export const hourOf = (t: Instant): number => wallOf(t).h;
