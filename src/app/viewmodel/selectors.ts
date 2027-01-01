// Pure derivations from state and data (docs/system-design.md §5.3).
import { dayKeyOf, dayRange } from "../model/time.ts";
import type { Instant, TimeRange } from "../model/types.ts";
import type { AppState } from "./types.ts";

/** Today and the 15 days after it: as far as the forecast goes. */
export const AVAILABLE_DAYS = 16;

export const selectTimeRange = (state: AppState): TimeRange => dayRange(state.selection.startDay, state.selection.days);

export const selectAvailable = (now: Instant): TimeRange => dayRange(dayKeyOf(now), AVAILABLE_DAYS);
