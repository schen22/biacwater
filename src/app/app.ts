// Composition root: wires providers, service, store and views (docs/system-design.md §1).
import { Sources } from "./model/enums.ts";
import { chartSource } from "./model/presentation.ts";
import { asInstant, MINUTE, parseDayKey } from "./model/time.ts";
import { createCache } from "./service/cache.ts";
import { openMeteoProvider } from "./service/providers/open-meteo.ts";
import { createTideFileProvider } from "./service/providers/tide-file.ts";
import { createWeatherService } from "./service/weather-service.ts";
import * as cursorInput from "./view/cursor.ts";
import * as dataTable from "./view/data-table.ts";
import * as dateBar from "./view/date-bar.ts";
import * as daySummary from "./view/day-summary.ts";
import * as dayTable from "./view/day-table.ts";
import * as hoverCard from "./view/hover-card.ts";
import * as sourceList from "./view/source-list.ts";
import * as statusNote from "./view/status-note.ts";
import * as timeChart from "./view/time-chart.ts";
import { goNow, init, keyStep, moveCursor, pickDate, tick } from "./viewmodel/actions.ts";
import { words } from "./viewmodel/copy.ts";
import { selectAvailable, selectChart, selectCursor, selectDaySummary, selectDayTable, selectSelection, selectSources, selectTideTable, selectTimeRange } from "./viewmodel/selectors.ts";
import { createStore } from "./viewmodel/store.ts";

const now = () => asInstant(Date.now());

/** What each slider speaks (aria-valuetext). One constant array: the selectors cache by identity. */
const SLIDER_IDS = ["tide", "wind", "windGust", "temperature", "humidity", "sky", "precipitationChance", "precipitationAmount"] as const;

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
  const day = find("#day-summary");
  const threeHours = find("#day-table");
  const template = find<HTMLTemplateElement>("#hero-metric");
  // One hover card per chart: while the cursor is in use, every chart shows its value at that time.
  const cardEl = find(".hover-card");
  const blankCard = cardEl.cloneNode(true) as HTMLElement;
  const charts = (["tide", "wind", "temperature", "humidity", "precipitation"] as const).map((id, i) => ({
    id,
    card: hoverCard.mount(i === 0 ? cardEl : (blankCard.cloneNode(true) as HTMLElement), template),
    view: timeChart.mount(find(`[data-chart="${id}"]`), (t) => {
      hoverOn = id;
      scrub(moveCursor(store.get(), t));
    }),
  }));
  // One slider under each chart, lined up with its plot; all move the one cursor.
  const sliders = charts.flatMap(({ id, view }) => view.range ? [{
    range: view.range,
    input: cursorInput.mount(view.range, {
      onPick: (t) => {
        hoverOn = id;
        scrub(moveCursor(store.get(), t));
      },
      onKey: (key) => {
        hoverOn = id;
        scrub(keyStep(store.get(), key, now()));
      },
    }),
  }] : []);
  /** The chart last in use; undefined while the hover cards are closed. They start open, at now. */
  let hoverOn: (typeof charts)[number]["id"] | undefined = "tide";
  let frame: number | undefined;
  find("[data-datum]").textContent = words.datum;

  /** At most one render per frame, however fast the pointer moves. */
  function schedule(): void {
    frame ??= requestAnimationFrame(render);
  }
  function scrub(next: ReturnType<typeof store.get>): void {
    store.set(next);
    // Also when the cursor didn't move: the card may have just opened.
    schedule();
  }
  function close(): void {
    hoverOn = undefined;
    for (const { card } of charts) card.hide();
  }

  function render(): void {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    const state = store.get();
    const set = service.current();
    const t = now();
    dateBar.fill(bar, selectSelection(state, t), state.followNow);
    daySummary.fill(day, selectDaySummary(state, set, t), Sources.openMeteo);
    dayTable.fill(threeHours, selectDayTable(state, set, t), Sources.openMeteo);
    dataTable.fill(table, selectTideTable(state, set, t), Sources.noaa);
    const sources = selectSources(set, t);
    // Every card links the sources of its data (PRD success 4).
    sourceList.fill(find("#day-summary .source-list"), sources.filter((s) => s.id === "openMeteo"));
    sourceList.fill(find("#day-table .source-list"), sources);
    // The slider speaks every metric; the card shows only the chart in use.
    const summary = selectCursor(state, set, SLIDER_IDS, t);
    for (const { input } of sliders) input.render(summary);
    for (const { id, view, card } of charts) {
      view.render(selectChart(id, state, set, t));
      sourceList.fill(view.sources, sources.filter((s) => s.id === chartSource(id)));
      view.setCursor(summary.t);
      const x = hoverOn === undefined ? undefined : view.xOf(summary.t);
      if (x === undefined) {
        card.hide();
        continue;
      }
      card.render(selectCursor(state, set, card.idsFor(id), t), id);
      card.show(view.plot, x);
    }
  }
  // A chart made in this frame has no cursor position until the next: draw again so its card opens.
  const loaded = () => {
    render();
    schedule();
  };
  const load = () => service.load(selectTimeRange(store.get()), loaded);

  let selection = store.get().selection;
  store.subscribe((state) => {
    if (state.selection !== selection) {
      selection = state.selection;
      close();
      void load();
    }
    schedule();
  });
  dateBar.wire(bar, {
    onPick: (value) => {
      const day = parseDayKey(value);
      if (day) store.set(pickDate(store.get(), day, now()));
    },
    onNow: () => store.set(goNow(store.get(), now())),
  });
  statusNote.wire(root, () => void load());
  // click, not pointerdown: a touch that scrolls the page must not close the cards.
  document.addEventListener("click", (event) => {
    const inside = sliders.some(({ range }) => event.target === range) || charts.some(({ view }) => event.target instanceof Node && view.plot.contains(event.target));
    if (!inside) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  // Tabbing away closes it. Pressing on a chart also blurs, but with nowhere focus went.
  for (const { range } of sliders) {
    range.addEventListener("blur", (event) => {
      // Moving between sliders keeps it open; anywhere else closes it.
      if (event.relatedTarget && !sliders.some((s) => s.range === event.relatedTarget)) close();
    });
  }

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
