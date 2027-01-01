// The one DOM writer for views (docs/system-design.md §6): text and attributes only, never HTML.
export interface Slot {
  readonly text?: string;
  /** null removes the attribute. */
  readonly attrs?: Readonly<Record<string, string | null>>;
  readonly hidden?: boolean;
}
export type Slots = Readonly<Record<string, Slot>>;

function apply(el: Element, { text, attrs, hidden }: Slot): void {
  if (text !== undefined && el.textContent !== text) el.textContent = text;
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
    // A used input ignores its value attribute.
    // …but never while the user is typing in it (the minute tick would wipe a half-typed date).
    if (name === "value" && value !== null && el instanceof HTMLInputElement && el.value !== value && el !== document.activeElement) el.value = value;
  }
  if (hidden !== undefined) el.toggleAttribute("hidden", hidden);
}

/** Applies each slot to the `data-slot` elements of that name in `root` (itself included). */
export function fillSlots(root: Element, slots: Slots): void {
  for (const [name, slot] of Object.entries(slots)) {
    const selector = `[data-slot="${name}"]`;
    if (root.matches(selector)) apply(root, slot);
    for (const el of root.querySelectorAll(selector)) apply(el, slot);
  }
}
