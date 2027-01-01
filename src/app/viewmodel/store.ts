// The one mutable holder of state (docs/system-design.md §5.1).
export interface Store<T> {
  get(): T;
  set(next: T): void;
  subscribe(fn: (state: T) => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const subscribers = new Set<(state: T) => void>();
  return {
    get: () => state,
    set(next) {
      if (next === state) return;
      state = next;
      for (const fn of subscribers) fn(state);
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
  };
}
