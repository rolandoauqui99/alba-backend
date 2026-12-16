import type { PlanPoint, ReportPlan } from './plan.js';
import { element, GREYS, round, serialize, tint, type SvgElement } from './svg.js';

export interface ModelPoint { x: number; y: number; z: number }
/** What a bar of the analytical model stands for: a wall as a wide column, a rigid arm, a lintel, a member of a frame. */
export type ModelBarKind = 'pier' | 'arm' | 'lintel' | 'frame';
/** The solid a bar is drawn as: its outline in plan, extruded from `bottom` up by `height`. m. */
export interface ModelPrism { points: readonly PlanPoint[]; bottom: number; height: number }
/**
 * A bar of the model as it is solved, in the plan's coordinates, m: in the colour the model is drawn with, named in the
 * legend by `label`; a pier named by its wall; the solid it is drawn as, where it has a section.
 */
export interface ModelBar { kind: ModelBarKind; label: string; color: string; start: ModelPoint; end: ModelPoint; levelId: string; wall?: string; prism?: ModelPrism }
/** The analytical model: its bars, the master node of each level's diaphragm, the fixed supports, and the colours of these two. */
export interface ReportModel {
  bars: readonly ModelBar[]; masters: readonly (ModelPoint & { levelId: string })[]; supports: readonly ModelPoint[];
  colors: { master: string; support: string };
}

/** How thick each kind is drawn as a line, the arms dashed; the order they are listed in. */
const LINES: Readonly<Record<ModelBarKind, { width: number; order: number; dash?: string }>> = {
  pier: { width: 2.2, order: 0 }, lintel: { width: 1.6, order: 1 }, frame: { width: 1.6, order: 2 }, arm: { width: 1.2, order: 3, dash: '3 2' },
};
const HEX = /^#[0-9a-f]{6}$/i;
const own = (color: string) => HEX.test(color) ? color : GREYS.mid;

/** A colour darkened: the amount of black mixed in, 0 to 1. */
function shade(color: string, amount: number): string {
  const channels = [1, 3, 5].map((at) => Number.parseInt(own(color).slice(at, at + 2), 16));
  return `#${channels.map((channel) => Math.round(channel * (1 - amount)).toString(16).padStart(2, '0')).join('')}`;
}

/** A fixed support as the drawings mark it, centred under the point: a plate and the ground hatched under it. */
function fixed(x: number, y: number, size: number, color: string): SvgElement[] {
  const step = size / 2, stroke = { stroke: own(color), 'stroke-linecap': 'round' };
  return [element('line', { x1: round(x - size), y1: round(y), x2: round(x + size), y2: round(y), ...stroke, 'stroke-width': round(size / 4) }),
    ...[0, 1, 2, 3].map((n) => { const from = x - size + (n + 0.75) * step; return element('line', { x1: round(from), y1: round(y), x2: round(from - step * 0.8), y2: round(y + step * 0.9), ...stroke, 'stroke-width': round(size / 6) }); })];
}

/** A bar as a line, in its colour, as thick as its kind. */
function barLine(bar: ModelBar, a: PlanPoint, b: PlanPoint, unit: number): SvgElement {
  const style = LINES[bar.kind];
  return element('line', { x1: round(a.x), y1: round(a.y), x2: round(b.x), y2: round(b.y), stroke: own(bar.color), 'stroke-width': round(style.width * unit), 'stroke-linecap': 'round',
    'stroke-dasharray': style.dash ? style.dash.split(' ').map((v) => round(Number(v) * unit)).join(' ') : undefined });
}

/** What the legend lists: each kind of bar drawn, once, by its label and colour, in the order of the kinds. */
const entries = (bars: readonly ModelBar[]) => [...new Map([...bars].sort((a, b) => LINES[a.kind].order - LINES[b.kind].order)
  .map((bar) => [`${bar.label}${bar.color}`, bar] as const)).values()];

/** The legend of what a figure draws, in one row under it, and how far right it reaches; a solid by a swatch, a line by a line. */
function legend(bars: readonly ModelBar[], extra: readonly { name: string; mark: 'master' | 'support' }[], colors: ReportModel['colors'], font: string, size: number, top: number, left: number, solid = false): { children: SvgElement[]; right: number } {
  const children: SvgElement[] = [];
  let x = left;
  const text = (name: string) => { children.push(element('text', { x: round(x + 1.6 * size), y: round(top), 'font-family': font, 'font-size': round(size), 'dominant-baseline': 'central', fill: GREYS.text }, [name])); x += 2.6 * size + name.length * 0.52 * size; };
  for (const bar of entries(bars)) {
    children.push(solid && bar.prism
      ? element('rect', { x: round(x + 0.1 * size), y: round(top - 0.45 * size), width: round(size), height: round(0.9 * size), fill: own(bar.color), stroke: shade(bar.color, 0.4), 'stroke-width': round(size / 14) })
      : barLine(bar, { x, y: top }, { x: x + 1.2 * size, y: top }, size / 9));
    text(bar.label);
  }
  for (const item of extra) {
    children.push(...(item.mark === 'master' ? [element('circle', { cx: round(x + 0.6 * size), cy: round(top), r: round(0.32 * size), fill: own(colors.master) })] : fixed(x + 0.6 * size, top - 0.2 * size, 0.45 * size, colors.support)));
    text(item.name);
  }
  return { children, right: x };
}

/**
 * The analytical model in isometric view, from the corner where X and Y start, in the colours the model is drawn with.
 * Each bar drawn as the solid it is solved as, its section along it, shaded by the side it shows; the faces from the
 * farthest to the nearest. A bar given without its solid, as a line. Each level's master node, named; the fixed
 * supports at the base, as the drawings mark a fixed end. A legend under it.
 */
export function modelIsometricSvg(model: ReportModel, { font }: { font: string }): string | undefined {
  if (!model.bars.length) return undefined;
  const { colors } = model;
  const cos = Math.cos(Math.PI / 6), sin = Math.sin(Math.PI / 6);
  const project = (p: ModelPoint) => ({ x: (p.x - p.y) * cos, y: -(p.x + p.y) * sin - p.z });
  // How far a point is from the viewer, along the direction of the view.
  const far = (p: ModelPoint) => p.x + p.y - p.z;
  const solids = model.bars.filter((bar) => bar.prism && bar.prism.points.length >= 3);
  const lines = model.bars.filter((bar) => !solids.includes(bar));
  const corners = solids.flatMap(({ prism }) => prism!.points.flatMap((p) => [{ ...p, z: prism!.bottom }, { ...p, z: prism!.bottom + prism!.height }]));
  const all = [...corners, ...lines.flatMap((bar) => [bar.start, bar.end]), ...model.masters, ...model.supports].map(project);
  const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y)), maxY = Math.max(...all.map((p) => p.y));
  const width = Math.max(maxX - minX, 1e-3), height = Math.max(maxY - minY, 1e-3), size = Math.max(width, height);
  const text = size / 60, margin = 3 * text, unit = size / 400;
  const at = (p: ModelPoint) => { const point = project(p); return { x: point.x - minX + margin, y: point.y - minY + margin }; };
  const face = (points: readonly ModelPoint[], fill: string, edge: string) => element('polygon', {
    points: points.map(at).map((p) => `${round(p.x)},${round(p.y)}`).join(' '), fill, stroke: edge, 'stroke-width': round(unit * 0.35), 'stroke-linejoin': 'round' });
  // The faces the viewer sees: the top, and each side turned towards it (towards -X or -Y); one list, farthest first.
  const faces: { depth: number; element: SvgElement }[] = [];
  // Each solid's sides the viewer sees: where their lowest edge's middle falls, and how deep they are.
  const sides = new Map<ModelBar, { foot: { x: number; y: number }; depth: number }[]>();
  for (const bar of solids) {
    const { points, bottom, height: rise } = bar.prism!, color = own(bar.color), edge = shade(color, 0.45);
    const area = points.reduce((sum, p, n) => { const q = points[(n + 1) % points.length]!; return sum + p.x * q.y - q.x * p.y; }, 0);
    const ring = area < 0 ? [...points].reverse() : points, top = bottom + rise;
    ring.forEach((p, n) => {
      const q = ring[(n + 1) % ring.length]!, normal = { x: q.y - p.y, y: p.x - q.x };
      if (normal.x + normal.y >= 0) return;
      const quad = [{ ...p, z: bottom }, { ...q, z: bottom }, { ...q, z: top }, { ...p, z: top }];
      const light = Math.abs(normal.x) > Math.abs(normal.y) ? shade(color, 0.22) : color;
      const depth = quad.reduce((sum, c) => sum + far(c), 0) / 4, a = at(quad[0]!), b = at(quad[1]!);
      faces.push({ depth, element: face(quad, light, edge) });
      sides.set(bar, [...(sides.get(bar) ?? []), { foot: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, depth }]);
    });
    const lid = ring.map((p) => ({ ...p, z: top }));
    faces.push({ depth: lid.reduce((sum, c) => sum + far(c), 0) / lid.length - 1e-3, element: face(lid, tint(color, 0.35), edge) });
  }
  // A bar without its solid among the faces, by the depth of its middle.
  for (const bar of lines) faces.push({ depth: (far(bar.start) + far(bar.end)) / 2 - 2e-3, element: barLine(bar, at(bar.start), at(bar.end), unit) });
  // A support under the solid it holds, at the middle of the lowest side of it the viewer sees, drawn just after that
  // side: a solid nearer covers it. A bare node, under itself, over everything.
  const loose: SvgElement[] = [];
  for (const p of model.supports) {
    const held = solids.find((bar) => Math.hypot(bar.start.x - p.x, bar.start.y - p.y) < 1e-6 && Math.abs(Math.min(bar.start.z, bar.end.z) - p.z) < 1e-6);
    const side = held && sides.get(held)?.reduce((low, item) => item.foot.y > low.foot.y ? item : low);
    if (side) faces.push({ depth: side.depth - 1e-6, element: element('g', {}, fixed(side.foot.x, side.foot.y + 1.5 * unit, 7 * unit, colors.support)) });
    else { const c = at(p); loose.push(...fixed(c.x, c.y + 1.5 * unit, 7 * unit, colors.support)); }
  }
  faces.sort((a, b) => b.depth - a.depth);
  const masters = model.masters.flatMap((p) => { const c = at(p); return [element('circle', { cx: round(c.x), cy: round(c.y), r: round(3 * unit), fill: own(colors.master), stroke: '#ffffff', 'stroke-width': round(unit * 0.6) }),
    element('text', { x: round(c.x + 1.2 * text), y: round(c.y), 'font-family': font, 'font-size': round(text), 'dominant-baseline': 'central', fill: own(colors.master) }, [p.levelId])]; });
  const bottom = height + 2 * margin;
  const key = legend(model.bars, [{ name: 'Nodo maestro', mark: 'master' }, ...(model.supports.length ? [{ name: 'Empotramiento', mark: 'support' as const }] : [])], colors, font, text, bottom + 0.6 * text, margin, solids.length > 0);
  return serialize(element('svg', { viewBox: `0 0 ${round(Math.max(width + 2 * margin, key.right))} ${round(bottom + 2 * text)}` }, [...faces.map((item) => item.element), ...loose, ...masters, ...key.children]));
}

/**
 * One level of the analytical model in plan, over the walls of the typical plan in grey, in the colours the model is
 * drawn with: each pier a point at the centroid of its transformed section, named by its wall; the rigid arms and
 * lintels at the level's top; its master node. A legend under it.
 */
export function modelPlanSvg(model: ReportModel, plan: ReportPlan, levelId: string, { font }: { font: string }): string | undefined {
  const bars = model.bars.filter((bar) => bar.levelId === levelId), master = model.masters.find((item) => item.levelId === levelId);
  if (!bars.length) return undefined;
  const { colors } = model;
  const all: PlanPoint[] = [...plan.walls.flatMap((wall) => wall.points), ...bars.flatMap((bar) => [bar.start, bar.end]), ...(master ? [master] : [])];
  const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y)), maxY = Math.max(...all.map((p) => p.y));
  const width = Math.max(maxX - minX, 1e-3), height = Math.max(maxY - minY, 1e-3), size = Math.max(width, height);
  const text = size / 55, margin = 0.05 * size, unit = size / 400;
  const at = (p: PlanPoint) => ({ x: p.x - minX + margin, y: maxY - p.y + margin });
  const ring = (points: readonly PlanPoint[], fill: string) => element('polygon', { points: points.map(at).map((p) => `${round(p.x)},${round(p.y)}`).join(' '), fill });
  const ground = plan.walls.map((wall) => ring(wall.points, tint(GREYS.mid, 0.55)));
  const columns = (plan.columns ?? []).map((column) => ring(column, tint(GREYS.mid, 0.55)));
  const flat = bars.filter((bar) => bar.kind !== 'pier' && Math.hypot(bar.end.x - bar.start.x, bar.end.y - bar.start.y) > 1e-6);
  // Arms under, lintels and frames over.
  const lines = [...flat].sort((a, b) => LINES[b.kind].order - LINES[a.kind].order).map((bar) => barLine(bar, at(bar.start), at(bar.end), unit));
  const piers = bars.filter((bar) => bar.kind === 'pier').flatMap((bar) => {
    const c = at(bar.start), color = own(bar.color);
    return [element('circle', { cx: round(c.x), cy: round(c.y), r: round(3.2 * unit), fill: color }),
      ...(bar.wall ? [element('text', { x: round(c.x + 0.5 * text), y: round(c.y - 0.7 * text), 'font-family': font, 'font-size': round(text), fill: color }, [bar.wall])] : [])];
  });
  const centre = master ? (() => { const c = at(master); return [element('circle', { cx: round(c.x), cy: round(c.y), r: round(4 * unit), fill: own(colors.master) }),
    element('text', { x: round(c.x + 0.8 * text), y: round(c.y + 0.9 * text), 'font-family': font, 'font-size': round(text), fill: own(colors.master) }, [`Nodo maestro ${levelId}`])]; })() : [];
  const bottom = height + 2 * margin;
  const key = legend(bars, master ? [{ name: 'Nodo maestro', mark: 'master' }] : [], colors, font, text, bottom + 0.6 * text, margin);
  return serialize(element('svg', { viewBox: `0 0 ${round(Math.max(width + 2 * margin, key.right))} ${round(bottom + 2 * text)}` }, [...ground, ...columns, ...lines, ...piers, ...centre, ...key.children]));
}
