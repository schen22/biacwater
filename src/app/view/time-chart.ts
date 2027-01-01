// TimeChart: a ChartVM drawn with uPlot (docs/design-system.md §6; docs/system-design.md §6).
import uPlot from "uplot";
import { ChartColors, LoadState, Sources } from "../model/enums.ts";
import type { ChartVM } from "../viewmodel/types.ts";
import { fillSlots, type Slots } from "./dom.ts";
import { slots as statusSlots } from "./status-note.ts";

export function slots(vm: ChartVM): Slots {
  const source = Object.values(Sources).find((s) => s.url === vm.sourceUrl);
  return {
    chart: { attrs: { "data-state": vm.status.state } },
    title: { text: vm.title },
    ...statusSlots(vm.status, source),
  };
}

/** Instants (ms) → uPlot's x in seconds. */
const seconds = (t: number) => t / 1000;

/** One x array for all series. null is a gap; undefined (no reading in this series) is joined over. */
export function chartData(vm: ChartVM): [number[], ...(number | null | undefined)[][]] {
  const times = [...new Set(vm.series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
  const columns = vm.series.map((s) => {
    const at = new Map(s.points);
    return times.map((t) => at.get(t));
  });
  return [times.map(seconds), ...columns];
}

export interface MarkBox { readonly x: number; readonly y: number; readonly width: number }
export interface PlacedMark { readonly left: number; readonly top: number }
export interface Bounds { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/**
 * Where each mark's label goes, in time order: above its point, or below when it would collide with
 * an earlier label or leave the top. Labels are kept inside the plot sideways.
 */
export function placeMarks(marks: readonly MarkBox[], height: number, gap: number, bounds: Bounds): PlacedMark[] {
  const placed: (PlacedMark & { width: number })[] = [];
  for (const { x, y, width } of marks) {
    const left = Math.max(bounds.left, Math.min(x - width / 2, bounds.left + bounds.width - width));
    const above = y - gap - height;
    const collides = placed.some((p) => left < p.left + p.width && p.left < left + width && above < p.top + height && p.top < above + height);
    const below = collides || above < bounds.top;
    placed.push({ left, width, top: below ? y + gap : above });
  }
  return placed.map(({ left, top }) => ({ left, top }));
}

/** Canvas can't use CSS variables, so the tokens are read when the chart is built. */
function theme() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const size = parseFloat(token("--text-xs")) * parseFloat(style.fontSize);
  return { token, size, family: token("--font") };
}

function build(el: HTMLElement, current: () => ChartVM, drawn: (u: uPlot) => void): uPlot {
  const vm = current();
  const { token, size, family } = theme();
  const ratio = () => uPlot.pxRatio;
  const ink = token("--ink");
  const muted = token("--muted");
  // Hex tokens, so two more digits make them translucent.
  const grid = `${token("--line")}40`;
  const font = `${size}px ${family}`;
  const axis = { stroke: muted, font, grid: { stroke: grid, width: 1 }, ticks: { show: false } };
  const colors = vm.series.map((s) => token(ChartColors[s.color]));

  const x = (u: uPlot, t: number) => u.valToPos(seconds(t), "x", true);

  function shadeNight(u: uPlot): void {
    const { ctx, bbox } = u;
    ctx.save();
    ctx.fillStyle = token("--night");
    for (const { start, end } of current().night) ctx.fillRect(x(u, start), bbox.top, x(u, end) - x(u, start), bbox.height);
    ctx.restore();
  }

  function overlay(u: uPlot): void {
    const { ctx, bbox } = u;
    const { now, marks, arrows } = current();
    const px = ratio();
    ctx.save();
    ctx.lineWidth = px;
    if (now !== undefined) {
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.moveTo(x(u, now), bbox.top);
      ctx.lineTo(x(u, now), bbox.top + bbox.height);
      ctx.stroke();
    }
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1.5 * px;
    for (const { t, rotateDeg } of arrows ?? []) {
      ctx.save();
      // Inset, so the first arrow (at the left edge) is whole.
      ctx.translate(Math.max(x(u, t), bbox.left + 6 * px), bbox.top + 8 * px);
      ctx.rotate((rotateDeg * Math.PI) / 180);
      ctx.beginPath();
      ctx.moveTo(0, 6 * px);
      ctx.lineTo(0, -6 * px);
      ctx.moveTo(-4 * px, -2 * px);
      ctx.lineTo(0, -6 * px);
      ctx.lineTo(4 * px, -2 * px);
      ctx.stroke();
      ctx.restore();
    }
    ctx.font = `${size * px}px ${family}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const points = marks.map((m) => ({ x: x(u, m.t), y: u.valToPos(m.value, "y", true), width: ctx.measureText(m.label).width }));
    const labels = placeMarks(points, size * px, 6 * px, bbox);
    points.forEach((point, i) => {
      ctx.fillStyle = colors[0]!;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3 * px, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.fillText(marks[i]!.label, labels[i]!.left, labels[i]!.top);
    });
    ctx.restore();
  }

  const series = vm.series.map((s, i): uPlot.Series => {
    const color = colors[i]!;
    const base = { stroke: color, width: 2, spanGaps: false, points: { show: false } };
    if (s.style === "area") return { ...base, fill: `${color}33`, fillTo: () => current().yRange[0] };
    if (s.style === "bars") return { ...base, width: 0, fill: color, paths: uPlot.paths.bars!({ size: [0.7, 24] }) };
    return base;
  });

  return new uPlot(
    {
      width: el.clientWidth,
      height: el.clientHeight,
      legend: { show: false },
      cursor: { show: false },
      padding: [null, 12, null, 0],
      scales: {
        x: { time: false, range: () => [seconds(current().timeRange.start), seconds(current().timeRange.end)] },
        y: { range: () => current().yRange },
      },
      axes: [
        {
          ...axis,
          size: 24,
          splits: () => current().ticks.map((tick) => seconds(tick.t)),
          // Labels as given: the view never formats a time.
          values: (_u, splits) => splits.map((split) => current().ticks.find((tick) => seconds(tick.t) === split)?.label ?? ""),
        },
        { ...axis, size: 32 },
      ],
      series: [{}, ...series],
      hooks: { drawClear: [shadeNight], draw: [overlay, drawn] },
    },
    chartData(vm),
    el,
  );
}

type Instant = ChartVM["timeRange"]["start"];

/** `el` is the component's root. The same ChartVM object again does nothing. */
export function mount(el: HTMLElement, onPick: (t: Instant) => void) {
  const plot = el.querySelector<HTMLElement>(".time-chart-plot")!;
  const line = document.createElement("div");
  line.className = "cursor-line";
  let vm: ChartVM | undefined;
  let chart: uPlot | undefined;
  let cursor: Instant | undefined;

  /** Pixels from the left of the plot area, once the chart has been drawn. */
  function offset(t: Instant): number | undefined {
    const x = chart?.valToPos(seconds(t), "x");
    return x !== undefined && Number.isFinite(x) ? x : undefined;
  }
  function placeLine(): void {
    const x = cursor === undefined ? undefined : offset(cursor);
    line.hidden = x === undefined;
    if (x !== undefined) line.style.transform = `translateX(${x}px)`;
  }

  const destroy = () => {
    chart?.destroy();
    chart = undefined;
  };
  function draw(): void {
    // Loading and error leave the box empty at full size.
    if (!vm || (vm.status.state !== LoadState.fresh && vm.status.state !== LoadState.stale)) return destroy();
    if (chart) return chart.setData(chartData(vm));
    chart = build(plot, () => vm!, placeLine);
    chart.over.append(line);
  }
  const retheme = () => {
    destroy();
    draw();
  };

  new ResizeObserver(() => chart?.setSize({ width: plot.clientWidth, height: plot.clientHeight })).observe(plot);
  new MutationObserver(retheme).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);

  // Drag and tap. A finger moving up or down is scrolling the page (touch-action: pan-y), so touch
  // picks only once it moves sideways, or lifts without having scrolled.
  let press: { x: number; y: number; dragging: boolean } | undefined;
  function pick(event: PointerEvent): void {
    if (!chart) return;
    const { left, width } = chart.over.getBoundingClientRect();
    const x = Math.max(0, Math.min(event.clientX - left, width));
    onPick((chart.posToVal(x, "x") * 1000) as Instant);
  }
  function drag(event: PointerEvent): void {
    press!.dragging = true;
    plot.setPointerCapture(event.pointerId);
    pick(event);
  }
  plot.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, dragging: false };
    if (event.pointerType !== "touch") drag(event);
  });
  plot.addEventListener("pointermove", (event) => {
    if (!press) return;
    if (press.dragging) return pick(event);
    const across = Math.abs(event.clientX - press.x);
    if (across > 6 && across > Math.abs(event.clientY - press.y)) drag(event);
  });
  plot.addEventListener("pointerup", (event) => {
    if (press) pick(event);
    press = undefined;
  });
  plot.addEventListener("pointercancel", () => {
    press = undefined;
  });

  return {
    plot,
    render(next: ChartVM): void {
      if (next === vm) return;
      vm = next;
      fillSlots(el, slots(vm));
      draw();
    },
    setCursor(t: Instant): void {
      cursor = t;
      placeLine();
    },
    /** The cursor's position inside `plot`; undefined while there is no chart. */
    xOf(t: Instant): number | undefined {
      const x = offset(t);
      return x === undefined ? undefined : chart!.over.offsetLeft + x;
    },
  };
}
