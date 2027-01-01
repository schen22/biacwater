// HoverCard: the cursor's time and readings beside the dashed line (docs/design-system.md §7).
import type { CursorVM } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";
import * as heroMetric from "./hero-metric.ts";

const GAP = 12;

export const slots = (vm: CursorVM): Slots => ({ time: { text: vm.label } });

/**
 * The card's left edge for a cursor at `x`: right of the cursor, flipped to the left near the right
 * edge. Where neither side has room it goes toward the roomier one, kept inside `width`.
 */
export function placeCard(x: number, card: number, width: number): number {
  const right = x + GAP;
  const left = x - GAP - card;
  const chosen = right + card <= width ? right : left >= 0 ? left : x < width / 2 ? right : left;
  return Math.max(0, Math.min(chosen, width - card));
}

export function mount(el: HTMLElement, template: HTMLTemplateElement) {
  const rows = heroMetric.mount(el.querySelector<HTMLElement>(".hover-card-rows")!, template);
  return {
    ids: rows.ids,
    render(vm: CursorVM): void {
      fillSlots(el, slots(vm));
      rows.render(vm.rows);
    },
    /** `x` is the cursor's position inside `host`. */
    show(host: HTMLElement, x: number): void {
      if (el.parentElement !== host) host.append(el);
      el.hidden = false;
      el.style.insetInlineStart = `${placeCard(x, el.offsetWidth, host.clientWidth)}px`;
    },
    hide(): void {
      el.hidden = true;
    },
  };
}
