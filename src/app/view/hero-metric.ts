// HeroMetric: one reading; containers list which ones in data-ids (docs/system-design.md §6).
import { Icons, Sources } from "../model/enums.ts";
import { heroMetricIds, type HeroMetricId } from "../model/presentation.ts";
import type { HeroMetricVM } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";
import { slots as statusSlots } from "./status-note.ts";

export function slots(vm: HeroMetricVM): Slots {
  const { label, value, unit, detail, reason, trend } = vm.text;
  const source = Object.values(Sources).find((s) => s.url === vm.sourceUrl);
  return {
    metric: { attrs: { "data-state": vm.status.state } },
    label: { text: label },
    icon: { attrs: { href: `#${Icons[vm.icon]}` } },
    rotate: { attrs: { style: vm.rotateDeg === undefined ? null : `--rot: ${vm.rotateDeg}deg` } },
    // Focusable only when there is a reason to reveal (DS §4).
    reading: { attrs: { title: reason ?? null, tabindex: reason ? "0" : null } },
    value: { text: value },
    unit: { text: unit },
    reason: { text: reason ?? "", hidden: !reason },
    trend: { text: trend ?? "", hidden: !trend },
    detail: { text: detail ?? "", hidden: !detail },
    ...statusSlots(vm.status, source),
  };
}

export const fill = (el: Element, vm: HeroMetricVM): void => fillSlots(el, slots(vm));

/** "tide,wind" → ids. Throws on an unknown one, so a typo in the markup is loud. */
export function parseIds(list: string): HeroMetricId[] {
  return list.split(",").map((raw) => {
    const id = heroMetricIds.find((known) => known === raw.trim());
    if (!id) throw new Error(`unknown hero metric id "${raw}"`);
    return id;
  });
}

/** Clones the template once per id in the container's data-ids. Keep `ids`: selectors cache per array. */
export function mount(container: HTMLElement, template: HTMLTemplateElement) {
  const ids = parseIds(container.dataset["ids"] ?? "");
  const cards = ids.map(() => {
    const card = template.content.firstElementChild!.cloneNode(true) as Element;
    container.append(card);
    return card;
  });
  return { ids, render: (vms: readonly HeroMetricVM[]) => vms.forEach((vm, i) => fill(cards[i]!, vm)) };
}
