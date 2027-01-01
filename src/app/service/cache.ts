// Last good answer per source, in localStorage (docs/system-design.md §3.5, §4.2).
import type { SourceId } from "../model/enums.ts";
import { MINUTE, asInstant } from "../model/time.ts";
import type { Forecast, Instant } from "../model/types.ts";

export const FRESH_MS = 30 * MINUTE;
const KEEP_MS = 24 * 60 * MINUTE;

export interface CacheEntry {
  readonly forecasts: readonly Forecast[];
  readonly fetchedAt: Instant;
  readonly state: "fresh" | "stale";
}

export interface Cache {
  /** null when there is nothing usable: absent, over 24 h old, unreadable or another version. */
  get(source: SourceId): CacheEntry | null;
  set(source: SourceId, forecasts: readonly Forecast[], fetchedAt: Instant): void;
}

/** Bump when the stored forecast types change, so old entries are refetched (v2: humidity, feels-like). */
const VERSION = 2;
const key = (source: SourceId) => `biacwater:v${VERSION}:${source}`;

export function createCache(storage: Pick<Storage, "getItem" | "setItem">, now: () => Instant): Cache {
  return {
    get(source) {
      try {
        const entry = JSON.parse(storage.getItem(key(source)) ?? "null") as
          { v?: unknown; fetchedAt?: unknown; forecasts?: unknown } | null;
        if (entry?.v !== VERSION || typeof entry.fetchedAt !== "number" || !Array.isArray(entry.forecasts)) return null;
        const age = now() - entry.fetchedAt;
        if (age > KEEP_MS) return null;
        return {
          forecasts: entry.forecasts as Forecast[],
          fetchedAt: asInstant(entry.fetchedAt),
          state: age < FRESH_MS ? "fresh" : "stale",
        };
      } catch {
        return null;
      }
    },
    set(source, forecasts, fetchedAt) {
      try {
        storage.setItem(key(source), JSON.stringify({ v: VERSION, fetchedAt, forecasts }));
      } catch {
        // Full or blocked: the page works without the cache.
      }
    },
  };
}
