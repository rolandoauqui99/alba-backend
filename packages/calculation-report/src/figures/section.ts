import type { PlanPoint } from './plan.js';
import { element, GREYS, round, serialize, type SvgElement } from './svg.js';

/** What a member of a wall's section is: the wall itself, a flange of a wall across, or a column. */
export type SectionMemberKind = 'wall' | 'flange' | 'column';
const KIND_NAMES: Readonly<Record<SectionMemberKind, string>> = { wall: 'Muro', flange: 'Ala', column: 'Columna' };

/** A wall's section as the model takes it, and as it is before: its members, each in the colour of its layer. */
export interface ReportSection {
  tag: string;
  /** The section transformed, in the colour of the wall's layer, and its centroid. m. */
  polygon: readonly PlanPoint[];
  centroid: PlanPoint;
  color: string;
  /** The wall, its flanges and its columns before the transformation. */
  members?: readonly { ring: readonly PlanPoint[]; color: string; kind?: SectionMemberKind }[];
}

const HEX = /^#[0-9a-f]{6}$/i;
const fill = (color: string) => HEX.test(color) ? color : GREYS.mid;

/** The largest a section reaches across or along, its members with it. m. */
export function sectionReach(section: ReportSection): number {
  const all = [...section.polygon, ...(section.members ?? []).flatMap((member) => member.ring)];
  if (!all.length) return 0;
  return Math.max(Math.max(...all.map((p) => p.x)) - Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y)) - Math.min(...all.map((p) => p.y)));
}

/** The edges where the members start and end along one axis, those closer than the least worth dimensioning merged. */
function stations(values: readonly number[], least: number): number[] {
  const sorted = [...values].sort((a, b) => a - b), kept: number[] = [];
  for (const value of sorted) if (!kept.length || value - kept[kept.length - 1]! > least) kept.push(value);
  if (kept.length > 1 && sorted[sorted.length - 1]! - kept[kept.length - 1]! > 1e-9) kept[kept.length - 1] = sorted[sorted.length - 1]!;
  return kept;
}

/**
 * The section drawn as it is, its members in their colours and dimensioned, and under it transformed, with the axes
 * through its centroid and where the centroid is. Each wall at its own scale, its long side across: the text the same
 * size in every drawing, near that of the tables when two go per row. A legend of the members drawn at the foot.
 * The lengths written by `measure`, in the unit the caption names.
 */
export function sectionSvg(section: ReportSection, { font, measure }: { font: string; measure(length: number): string }): string | undefined {
  if (!section.polygon.length) return undefined;
  const members = section.members ?? [];
  const raw = [...section.polygon, ...members.flatMap((member) => member.ring)];
  const spanX = Math.max(...raw.map((p) => p.x)) - Math.min(...raw.map((p) => p.x)), spanY = Math.max(...raw.map((p) => p.y)) - Math.min(...raw.map((p) => p.y));
  // A wall along Y turned to lie across, as one along X.
  const turn = spanY > spanX, local = (p: PlanPoint): PlanPoint => turn ? { x: p.y, y: -p.x } : p;
  const polygon = section.polygon.map(local), centroid = local(section.centroid);
  const parts = members.map((member) => ({ ...member, ring: member.ring.map(local) }));
  const all = [...polygon, ...parts.flatMap((part) => part.ring)];
  const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const width = Math.max(maxX - minX, 1e-3);
  /** How high a drawing reaches, and its height: each drawn only as high as it is. */
  const rise = (points: readonly PlanPoint[]) => { const low = Math.min(...points.map((p) => p.y)), high = Math.max(...points.map((p) => p.y)); return { low, high, height: Math.max(high - low, 1e-3) }; };
  const text = width / 23, small = 0.85 * text, line = round(width / 1400), left = 3.8 * text, right = 0.6 * text;
  const total = left + width + right;
  const children: SvgElement[] = [];
  const label = (value: string, x: number, y: number, { size = text, anchor = 'middle', weight = 'normal', rotate = false }: { size?: number; anchor?: string; weight?: string; rotate?: boolean } = {}) =>
    element('text', { x: round(x), y: round(y), 'font-family': font, 'font-size': round(size), 'font-weight': weight, 'text-anchor': anchor,
      'dominant-baseline': 'central', fill: GREYS.text, transform: rotate ? `rotate(-90 ${round(x)} ${round(y)})` : undefined }, [value]);
  const segment = (x1: number, y1: number, x2: number, y2: number, stroke: string = GREYS.text, dash?: string) =>
    element('line', { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), stroke, 'stroke-width': line, 'stroke-dasharray': dash });
  /** A drawing with its top at `top`, reaching up to `high`: its points to SVG, Y up. */
  const at = (top: number, high: number) => (p: PlanPoint) => ({ x: left + p.x - minX, y: top + high - p.y });
  const shape = (ring: readonly PlanPoint[], color: string, place: (p: PlanPoint) => PlanPoint) => element('polygon', {
    points: ring.map(place).map((p) => `${round(p.x)},${round(p.y)}`).join(' '), fill: fill(color), stroke: GREYS.text, 'stroke-width': line });
  const tick = text * 0.25, least = width * 0.02;

  let y = 0.3 * text;
  if (parts.length) {
    children.push(label('Real', left, y + 0.6 * text, { anchor: 'start', weight: 'bold' }));
    y += 1.5 * text;
    const top = y, { high, height } = rise(parts.flatMap((part) => part.ring)), place = at(top, high);
    children.push(...parts.map((part) => shape(part.ring, part.color, place)));
    // Dimensions in a chain: along under the section, across on its left.
    const along = stations(parts.flatMap((part) => part.ring.map((p) => p.x)), least), under = top + height + 0.7 * text;
    children.push(segment(place({ x: along[0]!, y: 0 }).x, under, place({ x: along[along.length - 1]!, y: 0 }).x, under));
    along.forEach((value, index) => {
      const x = place({ x: value, y: 0 }).x;
      children.push(segment(x, under - tick, x, under + tick), segment(x, top + height + 0.15 * text, x, under - tick, GREYS.axis));
      const next = along[index + 1];
      if (next !== undefined) children.push(label(measure(next - value), (x + place({ x: next, y: 0 }).x) / 2, under + 0.65 * text, { size: small }));
    });
    const across = stations(parts.flatMap((part) => part.ring.map((p) => p.y)), least), side = left - 0.6 * text;
    children.push(segment(side, place({ x: 0, y: across[0]! }).y, side, place({ x: 0, y: across[across.length - 1]! }).y));
    across.forEach((value, index) => {
      const yy = place({ x: 0, y: value }).y;
      children.push(segment(side - tick, yy, side + tick, yy));
      const next = across[index + 1];
      if (next !== undefined) children.push(label(measure(next - value), side - 0.35 * text, (yy + place({ x: 0, y: next }).y) / 2, { size: small, anchor: 'end' }));
    });
    y = under + 1.6 * text;
  }

  children.push(label('Transformada', left, y + 0.6 * text, { anchor: 'start', weight: 'bold' }));
  y += 1.5 * text;
  const top = y, { low, high, height } = rise(polygon), place = at(top, high), c = place(centroid);
  children.push(shape(polygon, section.color, place),
    segment(left - 0.3 * text, c.y, left + width + 0.3 * text, c.y, GREYS.axis, `${round(text * 0.5)} ${round(text * 0.3)}`),
    segment(c.x, top - 0.3 * text, c.x, top + height + 0.3 * text, GREYS.axis, `${round(text * 0.5)} ${round(text * 0.3)}`),
    element('circle', { cx: round(c.x), cy: round(c.y), r: round(text * 0.18), fill: GREYS.text }));
  y = top + height + 1.1 * text;
  children.push(label(`x̄ = ${measure(centroid.x - minX)}   ȳ = ${measure(centroid.y - low)}`, left, y, { size: small, anchor: 'start' }));
  y += 0.8 * text;

  // The legend: each kind of member drawn, in its colour.
  const kinds = [...new Map(parts.filter((part) => part.kind).map((part) => [`${part.kind}${part.color}`, part] as const)).values()];
  if (kinds.length) {
    y += 0.6 * text;
    let x = left;
    for (const part of kinds) {
      children.push(element('rect', { x: round(x), y: round(y - 0.35 * text), width: round(0.7 * text), height: round(0.7 * text), fill: fill(part.color), stroke: GREYS.text, 'stroke-width': line }));
      const name = KIND_NAMES[part.kind!];
      children.push(label(name, x + 0.95 * text, y, { size: small, anchor: 'start' }));
      x += 1.6 * text + name.length * 0.55 * small;
    }
    y += 0.8 * text;
  }
  return serialize(element('svg', { viewBox: `0 0 ${round(total)} ${round(y + 0.2 * text)}` }, children));
}
