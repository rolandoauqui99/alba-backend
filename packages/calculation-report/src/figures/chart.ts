import { element, GREYS, round, serialize, type SvgElement } from './svg.js';

export interface ChartPoint { x: number; y: number }
export interface ChartSeries { name: string; color: string; points: readonly ChartPoint[]; dashed?: boolean; markers?: boolean }
/** A line across the chart at a value of x, named: a limit, a period. */
export interface ChartMark { x: number; label: string; color: string; dashed?: boolean }
export interface LineChart {
  xLabel: string;
  yLabel: string;
  series: readonly ChartSeries[];
  marks?: readonly ChartMark[];
  /** Ticks of y named, the levels of a building; else numbers. */
  yTicks?: readonly { value: number; label: string }[];
  xMin?: number;
  font: string;
}

const WIDTH = 640, HEIGHT = 380, LEFT = 64, RIGHT = 150, TOP = 16, BOTTOM = 48;
const DASH = '6 4';

/** Ticks a reader counts in: 1, 2 or 5 times a power of ten, about five of them. */
function ticks(min: number, max: number): number[] {
  const span = max - min || Math.abs(max) || 1, raw = span / 5, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => span / value <= 6)!;
  const list: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step) list.push(Number(value.toPrecision(12)));
  return list;
}
const tickText = (value: number, all: readonly number[]) => {
  const step = all.length > 1 ? Math.abs(all[1]! - all[0]!) : Math.abs(value) || 1;
  return value.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
};

/** A chart of lines, as the report draws them: a light grid, its axes named, its series named beside it. */
export function lineChartSvg({ xLabel, yLabel, series, marks = [], yTicks, xMin = 0, font }: LineChart): string | undefined {
  const points = series.flatMap((item) => item.points);
  if (!points.length) return undefined;
  const xValues = [...points.map((p) => p.x), ...marks.map((mark) => mark.x), xMin];
  const yValues = [...points.map((p) => p.y), ...(yTicks ?? []).map((tick) => tick.value)];
  const xTicks = ticks(Math.min(...xValues), Math.max(...xValues) * 1.05);
  const [x0, x1] = [xTicks[0]!, xTicks.at(-1)!];
  const yList = yTicks ?? ticks(Math.min(...yValues), Math.max(...yValues)).map((value) => ({ value, label: '' }));
  const yNumbers = yList.map((tick) => tick.value), [y0, y1] = [Math.min(0, ...yNumbers), Math.max(...yNumbers, ...yValues)];
  const plotW = WIDTH - LEFT - RIGHT, plotH = HEIGHT - TOP - BOTTOM;
  const sx = (x: number) => round(LEFT + (x - x0) / (x1 - x0 || 1) * plotW), sy = (y: number) => round(TOP + plotH - (y - y0) / (y1 - y0 || 1) * plotH);
  const text = (x: number, y: number, value: string, anchor: string, size = 11, transform?: string): SvgElement =>
    element('text', { x, y, 'font-family': font, 'font-size': size, 'text-anchor': anchor, fill: GREYS.text, transform }, [value]);
  const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, width: number, dashed?: boolean): SvgElement =>
    element('line', { x1, y1, x2, y2, stroke, 'stroke-width': width, 'stroke-dasharray': dashed ? DASH : undefined });
  const yLabels = yTicks ? yList.map((tick) => tick.label) : yList.map((tick) => tickText(tick.value, yNumbers));
  // The legend beside the plot: each series and each mark by its line.
  const legend = [...series.map((item) => ({ label: item.name, color: item.color, dashed: item.dashed })), ...marks.map((mark) => ({ label: mark.label, color: mark.color, dashed: mark.dashed }))];
  return serialize(element('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}` }, [
    ...xTicks.map((value) => line(sx(value), TOP, sx(value), TOP + plotH, GREYS.grid, 0.8)),
    ...yList.map((tick) => line(LEFT, sy(tick.value), LEFT + plotW, sy(tick.value), GREYS.grid, 0.8)),
    element('rect', { x: LEFT, y: TOP, width: plotW, height: plotH, fill: 'none', stroke: GREYS.axis, 'stroke-width': 1 }),
    ...xTicks.map((value) => text(sx(value), TOP + plotH + 16, tickText(value, xTicks), 'middle', 10)),
    ...yList.map((tick, index) => text(LEFT - 6, sy(tick.value) + 4, yLabels[index]!, 'end', 10)),
    text(LEFT + plotW / 2, HEIGHT - 8, xLabel, 'middle'),
    text(14, TOP + plotH / 2, yLabel, 'middle', 11, `rotate(-90 14 ${TOP + plotH / 2})`),
    ...marks.map((mark) => line(sx(mark.x), TOP, sx(mark.x), TOP + plotH, mark.color, 1.4, mark.dashed)),
    ...series.map((item) => element('polyline', { points: item.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' '), fill: 'none', stroke: item.color, 'stroke-width': 2, 'stroke-dasharray': item.dashed ? DASH : undefined })),
    ...series.filter((item) => item.markers).flatMap((item) => item.points.map((p) => element('circle', { cx: sx(p.x), cy: sy(p.y), r: 3, fill: item.color }))),
    ...legend.flatMap((entry, index) => {
      const y = TOP + 10 + index * 20, x = LEFT + plotW + 14;
      return [line(x, y, x + 22, y, entry.color, 2, entry.dashed), text(x + 28, y + 4, entry.label, 'start', 10)];
    }),
  ]));
}

/** A value constant along each storey, as a line in steps up the building: storey shears, drifts. */
export function storeySteps(stories: readonly { bottom: number; top: number; value: number }[]): ChartPoint[] {
  return [...stories].sort((a, b) => a.bottom - b.bottom).flatMap((story) => [{ x: story.value, y: story.bottom }, { x: story.value, y: story.top }]);
}
