// StatusNote: the note, Retry and source link of one Status (docs/design-system.md §4, §12).
import { LoadState } from "../model/enums.ts";
import { words } from "../viewmodel/copy.ts";
import type { Status } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";

export interface SourceLink { readonly name: string; readonly url: string }

/** Retry and the source link show only on error; without `source` there is no link. */
export function slots(status: Status, source?: SourceLink): Slots {
  const failed = status.state === LoadState.error;
  return {
    note: { text: status.note ?? "", attrs: { "data-state": status.state } },
    retry: { text: words.retry, hidden: !failed },
    source: { text: source?.name ?? "", attrs: { href: source?.url ?? null }, hidden: !failed || !source },
  };
}

export const fill = (el: Element, status: Status, source?: SourceLink): void => fillSlots(el, slots(status, source));

/** One listener for every Retry button under `root`, including ones added later. */
export function wire(root: Element, onRetry: () => void): void {
  root.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-retry]")) onRetry();
  });
}
