// One pure function per human action (docs/system-design.md §5.1).
import { asInstant, dayKeyOf, dayRange, MINUTE, onDay, toMinute } from "../model/time.ts";
import type { DayKey, Instant } from "../model/types.ts";
import { AVAILABLE_DAYS, selectTimeRange } from "./selectors.ts";
import type { AppState } from "./types.ts";

const HOUR = 60 * MINUTE;

export function init(now: Instant): AppState {
  return { selection: { startDay: dayKeyOf(now), days: 1 }, cursor: toMinute(now), followNow: true };
}

export function pickDate(s: AppState, day: DayKey, now: Instant): AppState {
  const today = dayKeyOf(now);
  const { days } = s.selection;
  // The last start day that keeps the whole selection inside the available days.
  const last = dayKeyOf(asInstant(dayRange(today, AVAILABLE_DAYS - days + 1).end - 1));
  const startDay = day < today ? today : day > last ? last : day;
  const selection = { startDay, days };
  return startDay === today
    ? { selection, cursor: toMinute(now), followNow: true }
    : { selection, cursor: onDay(s.cursor, startDay), followNow: false };
}

export function moveCursor(s: AppState, t: Instant): AppState {
  const { start, end } = selectTimeRange(s);
  const cursor = asInstant(Math.min(Math.max(toMinute(t), start), end - MINUTE));
  return cursor === s.cursor && !s.followNow ? s : { ...s, cursor, followNow: false };
}

export function goNow(s: AppState, now: Instant): AppState {
  return { selection: { startDay: dayKeyOf(now), days: s.selection.days }, cursor: toMinute(now), followNow: true };
}

/** Each minute boundary. Returns `s` itself when nothing changed, so nobody is notified. */
export function tick(s: AppState, now: Instant): AppState {
  const today = dayKeyOf(now);
  const { startDay, days } = s.selection;
  if (s.followNow) {
    const cursor = toMinute(now);
    if (startDay === today && cursor === s.cursor) return s;
    return { selection: startDay === today ? s.selection : { startDay: today, days }, cursor, followNow: true };
  }
  if (startDay >= today) return s;
  return { selection: { startDay: today, days }, cursor: onDay(s.cursor, today), followNow: false };
}

export function keyStep(s: AppState, key: string, _now: Instant): AppState {
  const step = (ms: number) => moveCursor(s, asInstant(s.cursor + ms));
  switch (key) {
    case "ArrowLeft": return step(-MINUTE);
    case "ArrowRight": return step(MINUTE);
    case "PageUp": return step(HOUR);
    case "PageDown": return step(-HOUR);
    case "Home": return moveCursor(s, selectTimeRange(s).start);
    case "End": return moveCursor(s, asInstant(selectTimeRange(s).end - MINUTE));
    default: return s;
  }
}
