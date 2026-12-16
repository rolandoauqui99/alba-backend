import { element, GREYS, ratioColor, round, serialize, type SvgElement } from './svg.js';

export interface PlanPoint { x: number; y: number }
export interface PlanWall { tag: string; direction: 'x' | 'y'; points: readonly PlanPoint[] }
/** A plan as the steps keep it, in metres: walls, lintels, columns and slabs. */
export interface ReportPlan { walls: readonly PlanWall[]; lintels: readonly (readonly PlanPoint[])[]; slabs: readonly (readonly PlanPoint[])[]; columns?: readonly (readonly PlanPoint[])[] }
/** A part of a slab and the support that takes its load; `angle` the direction its text is written along, rad, counter-clockwise. */
export interface TributaryCell { supportTag: string; area: number; points: readonly PlanPoint[]; angle?: number }
/** How a slab panel spans, one way along X or Y or both ways, marked at a point inside it; `half` the most its symbol may reach from it there. m. */
export interface SlabSpan { center: PlanPoint; half: number; direction: 'x' | 'y' | 'both' }
/** The colours the project draws its plan with: each wall that of its layer; columns, lintels and slabs those of theirs. */
export interface PlanColors { wall(tag: string): string; column: string; lintel: string; slab: string }

const centroid = (points: readonly PlanPoint[]): PlanPoint => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });

/** Text over a colour: dark on a light one, white on a dark one. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255) as [number, number, number];
  const linear = (c: number) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) > 0.35 ? GREYS.text : '#ffffff';
}
/** A colour as SVG takes it, the project's own when it is one; a neutral grey otherwise. */
const color = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : GREYS.mid;

/** The frame of a plan: its points to SVG, Y up as in the drawing, and the size its text is written at. */
function frame(plan: ReportPlan, font: string) {
  const all = [...plan.walls.flatMap((wall) => wall.points), ...plan.slabs.flat(), ...plan.lintels.flat(), ...(plan.columns ?? []).flat()];
  if (!all.length) return undefined;
  const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y)), maxY = Math.max(...all.map((p) => p.y));
  const width = Math.max(maxX - minX, 1e-3), height = Math.max(maxY - minY, 1e-3), size = Math.max(width, height), margin = 0.04 * size;
  const at = (p: PlanPoint) => ({ x: round(p.x - minX + margin), y: round(maxY - p.y + margin) });
  const polygon = (points: readonly PlanPoint[], fill: string, stroke = 'none', strokeWidth = 0.002): SvgElement => element('polygon',
    { points: points.map((p) => { const own = at(p); return `${own.x},${own.y}`; }).join(' '), fill, stroke, 'stroke-width': round(strokeWidth * size) });
  const text = size / 55;
  /** Text centred on a point, turned by `angle` rad counter-clockwise; a line under another when it has several. */
  const label = (lines: string | readonly string[], p: PlanPoint, fill: string, angle = 0, weight = 'normal'): SvgElement => {
    const { x, y } = at(p), all = typeof lines === 'string' ? [lines] : lines, degrees = round(angle * 180 / Math.PI);
    // The SVG's Y grows down: counter-clockwise on the plan is a negative turn.
    return element('g', { transform: degrees ? `rotate(${-degrees} ${x} ${y})` : undefined }, all.map((line, index) => element('text', {
      x, y: round(y + (index - (all.length - 1) / 2) * 1.15 * text), 'font-family': font, 'font-size': round(text), 'font-weight': weight,
      'text-anchor': 'middle', 'dominant-baseline': 'central', fill: textOn(fill) }, [line])));
  };
  /**
   * The way a slab spans, as the drawings mark it and the application draws it: a line along the span with its tips bent
   * to opposite sides, two crossed when it spans both ways; once for each panel, where the panel has most room.
   */
  const span = ({ center, half: room, direction }: SlabSpan): SvgElement[] => {
    // One size for every panel, that of the plan; smaller only where a panel has no room for it.
    const half = Math.min(size / 32, room), c = at(center), tip = half * 0.4;
    const corners = [[-half + tip, -tip], [-half, 0], [half, 0], [half - tip, tip]] as const;
    // Across: the same line turned a quarter, as the SVG's Y grows down.
    const line = (turned: boolean) => element('polyline', { fill: 'none', stroke: GREYS.text, 'stroke-width': round(size / 500), 'stroke-linejoin': 'round',
      points: corners.map(([x, y]) => turned ? `${round(c.x + y)},${round(c.y - x)}` : `${round(c.x + x)},${round(c.y + y)}`).join(' ') });
    return [...(direction !== 'y' ? [line(false)] : []), ...(direction !== 'x' ? [line(true)] : [])];
  };
  /** The plan drawn, as SVG text. */
  const drawing = (children: readonly SvgElement[]) => serialize(element('svg', { viewBox: `0 0 ${round(width + 2 * margin)} ${round(height + 2 * margin)}` }, children));
  return { polygon, label, span, drawing };
}

/** What every plan draws under its own: slabs, lintels and columns in the colours of their layers. */
const ground = (own: NonNullable<ReturnType<typeof frame>>, plan: ReportPlan, colors: PlanColors, slabFill = color(colors.slab)) => [
  ...plan.slabs.map((slab) => own.polygon(slab, slabFill, GREYS.mid)),
  ...plan.lintels.map((lintel) => own.polygon(lintel, color(colors.lintel))),
];

/** The typical plan as the project draws it: each wall in the colour of its layer, named. */
export function planSvg(plan: ReportPlan, { font, colors, labels = true, spans = [] }: { font: string; colors: PlanColors; labels?: boolean; spans?: readonly SlabSpan[] }): string | undefined {
  const own = frame(plan, font);
  if (!own) return undefined;
  return own.drawing([
    ...ground(own, plan, colors, '#ffffff'),
    ...spans.flatMap(own.span),
    ...plan.walls.map((wall) => own.polygon(wall.points, color(colors.wall(wall.tag)))),
    ...(plan.columns ?? []).map((column) => own.polygon(column, color(colors.column))),
    ...(labels ? plan.walls.map((wall) => own.label(wall.tag, centroid(wall.points), color(colors.wall(wall.tag)), wall.direction === 'y' ? Math.PI / 2 : 0)) : []),
  ]);
}

/**
 * The tributary areas of the slabs, each in the colour of its support's layer, with its area: the colour tells the
 * support it goes to; the walls and columns over them.
 */
export function tributarySvg(plan: ReportPlan, cells: readonly TributaryCell[], { font, colors, area, measure }: {
  font: string; colors: PlanColors; area(tag: string): string; measure(area: number): string;
}): string | undefined {
  const own = frame(plan, font);
  if (!own || !cells.length) return undefined;
  return own.drawing([
    ...ground(own, plan, colors, '#ffffff'),
    ...cells.map((cell) => own.polygon(cell.points, color(area(cell.supportTag)), '#ffffff', 0.0012)),
    ...plan.walls.map((wall) => own.polygon(wall.points, color(colors.wall(wall.tag)))),
    ...(plan.columns ?? []).map((column) => own.polygon(column, color(colors.column))),
    ...cells.map((cell) => own.label(measure(cell.area), centroid(cell.points), color(area(cell.supportTag)), cell.angle)),
  ]);
}

/** How much wider a plan is than tall: past about 1.3, it reads better on a page turned. */
export function planAspect(plan: ReportPlan): number {
  const all = [...plan.walls.flatMap((wall) => wall.points), ...plan.slabs.flat()];
  if (!all.length) return 1;
  const width = Math.max(...all.map((p) => p.x)) - Math.min(...all.map((p) => p.x)), height = Math.max(...all.map((p) => p.y)) - Math.min(...all.map((p) => p.y));
  return height > 0 ? width / height : 1;
}

/** The walls of a level by how much of its limit each one's demand takes: green to 0.70, amber to 1.00, red above. */
export function ratioPlanSvg(plan: ReportPlan, ratios: ReadonlyMap<string, number>, { font, colors, shown }: { font: string; colors: PlanColors; shown: (ratio: number) => string }): string | undefined {
  const own = frame(plan, font);
  if (!own) return undefined;
  const fill = (tag: string) => { const ratio = ratios.get(tag); return ratio === undefined ? GREYS.mid : ratioColor(ratio); };
  return own.drawing([
    ...ground(own, plan, colors, '#ffffff'),
    ...plan.walls.map((wall) => own.polygon(wall.points, fill(wall.tag))),
    ...(plan.columns ?? []).map((column) => own.polygon(column, color(colors.column))),
    ...plan.walls.map((wall) => { const ratio = ratios.get(wall.tag); return own.label(ratio === undefined ? wall.tag : `${wall.tag}  ${shown(ratio)}`, centroid(wall.points), fill(wall.tag), wall.direction === 'y' ? Math.PI / 2 : 0, 'bold'); }),
  ]);
}
