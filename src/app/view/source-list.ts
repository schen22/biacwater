// SourceList: where the data comes from, with a comparison site each (docs/design-system.md §12).
import type { SourceVM } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";
import { slots as statusSlots } from "./status-note.ts";

function itemSlots(vm: SourceVM): Slots {
  return {
    name: { text: vm.name, attrs: { href: vm.url } },
    compare: { attrs: { href: vm.compareUrl ?? null }, hidden: !vm.compareUrl },
    // The name is already a link, so the note adds none.
    ...statusSlots(vm.status),
  };
}

/** Flat, keyed "<source>.<slot>". */
export const slots = (vms: readonly SourceVM[]): Slots =>
  Object.fromEntries(vms.flatMap((vm) => Object.entries(itemSlots(vm)).map(([name, slot]) => [`${vm.id}.${name}`, slot])));

export function fill(el: Element, vms: readonly SourceVM[]): void {
  const list = el.querySelector("ul")!;
  const template = el.querySelector("template")!;
  vms.forEach((vm, i) => {
    let item = list.children[i];
    if (!item) {
      item = template.content.firstElementChild!.cloneNode(true) as Element;
      list.append(item);
    }
    fillSlots(item, itemSlots(vm));
  });
}
