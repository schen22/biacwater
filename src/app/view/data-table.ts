// DataTable: rows of ready strings, here the daily tides (docs/design-system.md §12).
import { LoadState } from "../model/enums.ts";
import { NO_VALUE } from "../viewmodel/copy.ts";
import type { TableVM } from "../viewmodel/types.ts";
import { fillSlots, type Slot, type Slots } from "./dom.ts";
import { slots as statusSlots, type SourceLink } from "./status-note.ts";

/** A day usually has four tides: placeholders at that size keep the page still while loading. */
const LOADING_ROWS = 4;

/** What the body shows: the rows, or placeholders when there are none. */
function bodyRows({ rows, columns, status }: TableVM): readonly (readonly string[])[] {
  if (rows.length) return rows;
  return Array.from({ length: status.state === LoadState.loading ? LOADING_ROWS : 1 }, () => columns.map(() => NO_VALUE));
}

export function slots(vm: TableVM, source?: SourceLink): Slots {
  const cells: Record<string, Slot> = {};
  vm.columns.forEach((text, c) => (cells[`col${c}`] = { text }));
  bodyRows(vm).forEach((row, r) => row.forEach((text, c) => (cells[`r${r}c${c}`] = { text })));
  return { table: { attrs: { "data-state": vm.status.state } }, ...cells, ...statusSlots(vm.status, source) };
}

function cell(tag: "th" | "td", name: string, scope?: "col" | "row"): HTMLElement {
  const el = document.createElement(tag);
  el.dataset["slot"] = name;
  el.className = "num";
  if (scope) el.setAttribute("scope", scope);
  return el;
}

/** The last view model drawn into each table: the same object means nothing to rebuild. */
const drawn = new WeakMap<Element, TableVM>();

export function fill(el: Element, vm: TableVM, source?: SourceLink): void {
  // Rebuilding rows on every drag frame would lose a reader's place and any selection.
  if (drawn.get(el) === vm) return;
  drawn.set(el, vm);
  el.querySelector("thead tr")!.replaceChildren(...vm.columns.map((_, c) => cell("th", `col${c}`, "col")));
  el.querySelector("tbody")!.replaceChildren(
    ...bodyRows(vm).map((row, r) => {
      const tr = document.createElement("tr");
      tr.append(...row.map((_, c) => (c === 0 ? cell("th", `r${r}c0`, "row") : cell("td", `r${r}c${c}`))));
      return tr;
    }),
  );
  fillSlots(el, slots(vm, source));
}
