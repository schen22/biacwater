// DayTable: one day in 3-hour rows, filled into a fixed skeleton (docs/design-system.md §12).
import { Icons, Sources, Trend } from "../model/enums.ts";
import { NO_VALUE } from "../viewmodel/copy.ts";
import type { DayTableVM } from "../viewmodel/types.ts";
import { fillSlots, type Slot, type Slots } from "./dom.ts";
import { slots as statusSlots, type SourceLink } from "./status-note.ts";

/** The one up-arrow, turned to show the tide's direction. */
const TREND_DEG: Record<Trend, number> = { [Trend.rising]: 0, [Trend.falling]: 180, [Trend.steady]: 90 };

const arrow = (deg: number | undefined): Slot =>
  ({ hidden: deg === undefined, attrs: { style: deg === undefined ? null : `--rot: ${deg}deg` } });
/** A second line, taken out when it has nothing to say. */
const line = (text: string): Slot => ({ text, hidden: !text });

export function slots(vm: DayTableVM, source?: SourceLink): Slots {
  const out: Record<string, Slot> = {
    dayTable: { attrs: { "data-state": vm.status.state } },
    title: { text: vm.title },
    updated: { text: vm.updated },
    sep: { hidden: vm.updated === "" },
    // The credits link their sources (PRD success 4).
    forecastLink: { attrs: { href: Sources.openMeteo.url } },
    tidesLink: { attrs: { href: Sources.noaa.url } },
  };
  vm.columns.forEach((text, c) => (out[`col${c}`] = { text }));
  vm.rows.forEach((row, i) => {
    const r = `r${i}`;
    out[r] = { attrs: { "aria-current": row.current ? "true" : null } };
    out[`${r}time`] = { text: row.time };
    out[`${r}tide`] = { text: row.tide };
    out[`${r}trend`] = arrow(row.trend && TREND_DEG[row.trend]);
    out[`${r}trendWord`] = { text: row.trendWord };
    out[`${r}extreme`] = line(row.extreme);
    out[`${r}dir`] = arrow(row.rotateDeg);
    out[`${r}wind`] = { text: row.wind };
    out[`${r}from`] = { text: row.windFrom };
    out[`${r}gust`] = { text: row.gust };
    out[`${r}temp`] = { text: row.temp };
    out[`${r}icon`] = { hidden: row.skyIcon === null };
    out[`${r}use`] = { attrs: { href: row.skyIcon === null ? null : `#${Icons[row.skyIcon]}` } };
    out[`${r}sky`] = { text: row.sky };
    out[`${r}rain`] = line(row.rain);
  });
  return { ...out, ...statusSlots(vm.status, source) };
}

/** The last view model drawn into each table: the same object means nothing to write. */
const drawn = new WeakMap<Element, DayTableVM>();

export function fill(el: Element, vm: DayTableVM, source?: SourceLink): void {
  // A drag renders every frame and the table has many slots; it does not follow the cursor.
  if (drawn.get(el) === vm) return;
  drawn.set(el, vm);
  fillSlots(el, slots(vm, source));
}
