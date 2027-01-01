// The native range input: the keyboard and screen-reader path to the cursor (docs/design-system.md §10).
import type { CursorVM } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";

type Instant = CursorVM["t"];
const STEP_MS = 60_000;
const STEPPED_KEYS = new Set(["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]);

/** The input counts whole minutes from the start of the time range. */
export const toInput = (t: Instant, min: Instant): number => Math.round((t - min) / STEP_MS);
export const fromInput = (value: number, min: Instant): Instant => (min + value * STEP_MS) as Instant;

export function slots(vm: CursorVM): Slots {
  return {
    // max comes before value, or the input would clamp the value to the old range.
    cursor: { attrs: { max: `${toInput(vm.max, vm.min)}`, value: `${toInput(vm.t, vm.min)}`, "aria-valuetext": vm.ariaValueText } },
  };
}

export interface Handlers {
  readonly onPick: (t: Instant) => void;
  /** The keys whose step the app decides (the native ones differ). */
  readonly onKey: (key: string) => void;
}

export function mount(input: HTMLInputElement, { onPick, onKey }: Handlers) {
  let min: Instant | undefined;
  input.addEventListener("input", () => {
    if (min !== undefined) onPick(fromInput(input.valueAsNumber, min));
  });
  input.addEventListener("keydown", (event) => {
    if (!STEPPED_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    onKey(event.key);
  });
  return {
    render(vm: CursorVM): void {
      min = vm.min;
      fillSlots(input, slots(vm));
    },
  };
}
