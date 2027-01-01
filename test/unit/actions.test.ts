// State and actions (docs/system-design.md §5.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { asInstant, dayKeyOf, dayRange, formatTime, MINUTE, parseDayKey } from "../../src/app/model/time.ts";
import type { DayKey, Instant } from "../../src/app/model/types.ts";
import { goNow, init, keyStep, moveCursor, pickDate, tick } from "../../src/app/viewmodel/actions.ts";
import { selectAvailable, selectTimeRange } from "../../src/app/viewmodel/selectors.ts";
import { createStore } from "../../src/app/viewmodel/store.ts";
import type { AppState } from "../../src/app/viewmodel/types.ts";

const HOUR = 60 * MINUTE;
const day = (text: string): DayKey => parseDayKey(text)!;
/** An instant `minutes` of elapsed time after Pacific midnight. */
const at = (text: string, minutes: number): Instant => asInstant(dayRange(day(text), 1).start + minutes * MINUTE);

function seeded(seed: number): (n: number) => number {
  let x = seed;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 2 ** 32) * n);
  };
}

function check(s: AppState, now: Instant, step: string): void {
  const range = selectTimeRange(s);
  const available = selectAvailable(now);
  assert.equal(s.cursor % MINUTE, 0, `${step}: whole minute`);
  assert.ok(range.start <= s.cursor && s.cursor < range.end, `${step}: cursor inside time range`);
  assert.ok(available.start <= range.start && range.end <= available.end, `${step}: range inside available`);
}

test("actions: invariants hold after random actions, including DST days", () => {
  const random = seeded(20261231);
  const keys = ["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Enter"];
  const dstDays = [day("2027-03-14"), day("2027-11-07")];
  for (const dst of dstDays) {
    const visited = new Set<DayKey>();
    for (let run = 0; run < 20; run++) {
      // Start a few days before the clock change, so the run picks it and then lives through it.
      let now = asInstant(dayRange(dst, 1).start - random(5 * 24 * 60) * MINUTE + random(MINUTE));
      let s = init(now);
      if (run % 2) s = pickDate({ ...s, selection: { ...s.selection, days: 3 } }, dayKeyOf(now), now);
      for (let i = 0; i < 150; i++) {
        const action = random(6);
        if (action === 0) {
          const pick = random(3) === 0 ? dst : dayKeyOf(asInstant(now + (random(22) - 3) * 24 * HOUR));
          s = pickDate(s, pick, now);
        } else if (action === 1) {
          const { start, end } = selectTimeRange(s);
          s = moveCursor(s, asInstant(start - HOUR + random(end - start + 2 * HOUR)));
        } else if (action === 2) s = goNow(s, now);
        else if (action === 3) s = keyStep(s, keys[random(keys.length)]!, now);
        else {
          now = asInstant(now + random(action === 4 ? 90 * MINUTE : 30 * HOUR));
          s = tick(s, now);
        }
        visited.add(s.selection.startDay);
        check(s, now, `${dst} run ${run} step ${i} action ${action}`);
      }
    }
    assert.ok(visited.has(dst), `${dst} was selected`);
  }
});

test("actions: pickDate today follows now; another day keeps the wall clock; tick rolls at midnight", () => {
  const now = at("2026-12-31", 16 * 60 + 12);
  const start = init(asInstant(now + 30_000));
  assert.deepEqual(start, { selection: { startDay: "2026-12-31", days: 1 }, cursor: now, followNow: true });

  const other = pickDate(start, day("2027-01-03"), now);
  assert.equal(other.followNow, false);
  assert.equal(formatTime(other.cursor, "full"), "Sun, Jan 3 · 4:12 PM");
  assert.deepEqual(pickDate(other, day("2026-12-31"), now), start);
  assert.equal(pickDate(start, day("2026-12-01"), now).selection.startDay, "2026-12-31");
  assert.equal(pickDate(start, day("2027-06-01"), now).selection.startDay, "2027-01-15");

  assert.equal(moveCursor(start, asInstant(0)).cursor, selectTimeRange(start).start);
  assert.equal(keyStep(start, "End", now).cursor, selectTimeRange(start).end - MINUTE);
  assert.equal(keyStep(start, "PageUp", now).cursor, now + HOUR);
  assert.equal(keyStep(start, "a", now), start);

  assert.equal(tick(start, asInstant(now + 20_000)), start);
  const midnight = at("2027-01-01", 0);
  assert.deepEqual(tick(start, midnight), { selection: { startDay: "2027-01-01", days: 1 }, cursor: midnight, followNow: true });
  assert.equal(tick(other, midnight), other);
  const parked = moveCursor(start, now);
  const moved = tick(parked, midnight);
  assert.equal(moved.followNow, false);
  assert.equal(formatTime(moved.cursor, "full"), "Fri, Jan 1 · 4:12 PM");

  const store = createStore(start);
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  store.set(start);
  store.set(parked);
  stop();
  store.set(other);
  assert.equal(calls, 1);
  assert.equal(store.get(), other);
});
