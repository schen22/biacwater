// DateBar: previous/next day, date input, back to now (docs/design-system.md §12).
import type { SelectionVM } from "../viewmodel/types.ts";
import { fillSlots, type Slot, type Slots } from "./dom.ts";

const step = (day: string | undefined): Slot => ({ attrs: { disabled: day ? null : "", "data-day": day ?? null } });

export function slots(vm: SelectionVM, followNow = true): Slots {
  return {
    label: { text: vm.label },
    input: { attrs: { value: vm.startDay, min: vm.min, max: vm.max } },
    prev: step(vm.prev),
    next: step(vm.next),
    now: { hidden: vm.isToday && followNow },
  };
}

export const fill = (el: Element, vm: SelectionVM, followNow = true): void => fillSlots(el, slots(vm, followNow));

export function wire(el: Element, { onPick, onNow }: { onPick: (day: string) => void; onNow: () => void }): void {
  const input = el.querySelector<HTMLInputElement>('[data-slot="input"]')!;
  // A half-typed year is out of range; acting on it would overwrite what is being typed.
  input.addEventListener("change", () => {
    if (input.value >= input.min && input.value <= input.max) onPick(input.value);
  });
  input.addEventListener("blur", () => {
    input.value = input.getAttribute("value") ?? "";
  });
  for (const name of ["prev", "next"]) {
    const button = el.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
    button.addEventListener("click", () => {
      const day = button.dataset["day"];
      if (day) onPick(day);
    });
  }
  el.querySelector('[data-slot="now"]')!.addEventListener("click", onNow);
}
