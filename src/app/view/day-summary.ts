// DaySummary: one day's figures as label-over-value pairs (docs/design-system.md §12).
import type { DaySummaryVM } from "../viewmodel/types.ts";
import { fillSlots, type Slot, type Slots } from "./dom.ts";
import { slots as statusSlots, type SourceLink } from "./status-note.ts";

export function slots(vm: DaySummaryVM, source?: SourceLink): Slots {
  const items: Record<string, Slot> = {};
  vm.items.forEach(({ label, value }, i) => {
    items[`label${i}`] = { text: label };
    items[`value${i}`] = { text: value };
  });
  return { day: { attrs: { "data-state": vm.status.state } }, ...items, ...statusSlots(vm.status, source) };
}

export const fill = (el: Element, vm: DaySummaryVM, source?: SourceLink): void => fillSlots(el, slots(vm, source));
