// State and view-model shapes (docs/system-design.md §5.1–5.2).
import type { Instant, Selection } from "../model/types.ts";

export interface AppState {
  readonly selection: Selection;
  /** A whole minute inside the selected time range. */
  readonly cursor: Instant;
  /** The cursor tracks the clock. */
  readonly followNow: boolean;
}
