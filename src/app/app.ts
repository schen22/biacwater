// Composition root: wires providers, service, store and views (docs/system-design.md §1).
import { Sources } from "./model/enums.ts";
import { asInstant, MINUTE, parseDayKey } from "./model/time.ts";
import { createCache } from "./service/cache.ts";
import { openMeteoProvider } from "./service/providers/open-meteo.ts";
import { createTideFileProvider } from "./service/providers/tide-file.ts";
import { createWeatherService } from "./service/weather-service.ts";
import * as dataTable from "./view/data-table.ts";
import * as dateBar from "./view/date-bar.ts";
import * as heroMetric from "./view/hero-metric.ts";
import * as sourceList from "./view/source-list.ts";
import * as statusNote from "./view/status-note.ts";
import * as timeChart from "./view/time-chart.ts";
import { goNow, init, pickDate, tick } from "./viewmodel/actions.ts";
import { words } from "./viewmodel/copy.ts";
import { selectAvailable, selectChart, selectHeroMetrics, selectSelection, selectSources, selectTideTable, selectTimeRange } from "./viewmodel/selectors.ts";
import { createStore } from "./viewmodel/store.ts";

const now = () => asInstant(Date.now());

/** localStorage, or memory where even reading the property throws (blocked storage). */
function storage(): Pick<Storage, "getItem" | "setItem"> {
  try {
    if (window.localStorage) return window.localStorage;
  } catch {
    // Falls through.
  }
  const memory = new Map<string, string>();
  return { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => void memory.set(key, value) };
}

function start(root: Element): void {
  const find = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const service = createWeatherService({
    providers: { openMeteo: openMeteoProvider, noaa: createTideFileProvider({ fetch: (url, options) => fetch(url, options) }) },
    cache: createCache(storage(), now),
    now,
  });
  const store = createStore(init(now()));
  const bar = find("#date-bar");
  const table = find("#tide-table");
  const list = find("#source-list");
  const hero = heroMetric.mount(find(".hero-list"), find<HTMLTemplateElement>("#hero-metric"));
  const charts = (["tide", "wind"] as const).map((id) => ({ id, view: timeChart.mount(find(`[data-chart="${id}"]`)) }));
  find("[data-datum]").textContent = words.datum;

  function render(): void {
    const state = store.get();
    const set = service.current();
    const t = now();
    dateBar.fill(bar, selectSelection(state, t), state.followNow);
    hero.render(selectHeroMetrics(state, set, t, hero.ids));
    for (const { id, view } of charts) view.render(selectChart(id, state, set, t));
    dataTable.fill(table, selectTideTable(state, set, t), Sources.noaa);
    sourceList.fill(list, selectSources(set, t));
  }
  const load = () => service.load(selectTimeRange(store.get()), render);

  let selection = store.get().selection;
  store.subscribe((state) => {
    if (state.selection !== selection) {
      selection = state.selection;
      void load();
    }
    render();
  });
  dateBar.wire(bar, {
    onPick: (value) => {
      const day = parseDayKey(value);
      if (day) store.set(pickDate(store.get(), day, now()));
    },
    onNow: () => store.set(goNow(store.get(), now())),
  });
  statusNote.wire(root, () => void load());

  const everyMinute = () =>
    setTimeout(() => {
      store.set(tick(store.get(), now()));
      // Also when the state is unchanged: "today" and the date limits may not be.
      render();
      everyMinute();
    }, MINUTE - (now() % MINUTE));

  render();
  everyMinute();
  void load().then(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1000));
    idle(() => service.prefetch(selectAvailable(now())));
  });
}

const root = document.getElementById("conditions");
if (root) start(root);
