/**
 * How the slab panels of a floor go on into one another over the walls and beams between them: what the design of a
 * one-way slab (its joists' spans, and which of their ends are continuous) and of a two-way slab (which of its edges
 * are continuous) is read from. Plain geometry, in metres, in the plan's coordinates; no norm in it.
 *
 * - A panel is taken by the rectangle that holds it, square to the plan's axes, as slabs between walls are drawn; one
 *   that does not fill its rectangle is said to be irregular.
 * - Two panels go on into one another across a side when they lie on either side of a support no wider than
 *   SUPPORT_WIDTH and face each other along it for some of its length.
 * - A side is continuous when the panels across it face at least CONTINUOUS_SHARE of it: the engineer's criterion
 *   for a side that is partly free, not the norm's.
 */

export interface Point { x: number; y: number }
export interface SlabOutline { id: string; label: string; points: readonly Point[] }
export type Axis = 'x' | 'y';
export type Side = 'x-' | 'x+' | 'y-' | 'y+';
export const SIDES: readonly Side[] = ['x-', 'x+', 'y-', 'y+'];

/** The widest support two panels go on into one another across: a wall or a beam. */
export const SUPPORT_WIDTH = 0.4;
/** The share of a side the panels across it must face for it to be continuous. */
export const CONTINUOUS_SHARE = 0.5;
/** A panel fills its rectangle when its area is within this share of it. */
const RECTANGULAR = 0.02;
/** Lengths closer than this are the same. */
const SAME = 1e-6;

export interface PanelBox { id: string; label: string; min: Point; max: Point; rectangular: boolean }
/** A panel across one of its sides: how far apart they stand, the support between them, and how much of the side they face. */
export interface Neighbour { id: string; gap: number; overlap: number }
export interface PanelContinuity {
  box: PanelBox;
  /** Its spans along each axis, between the supports. */
  span: Record<Axis, number>;
  neighbours: Record<Side, readonly Neighbour[]>;
  continuous: Record<Side, boolean>;
}

const area = (points: readonly Point[]) => Math.abs(points.reduce((sum, p, n) => { const q = points[(n + 1) % points.length]!; return sum + p.x * q.y - q.x * p.y; }, 0) / 2);

export function boxOf(outline: SlabOutline): PanelBox {
  const xs = outline.points.map((p) => p.x), ys = outline.points.map((p) => p.y);
  const min = { x: Math.min(...xs), y: Math.min(...ys) }, max = { x: Math.max(...xs), y: Math.max(...ys) };
  const full = (max.x - min.x) * (max.y - min.y);
  return { id: outline.id, label: outline.label, min, max, rectangular: full > 0 && Math.abs(area(outline.points) - full) <= RECTANGULAR * full };
}

const axisOf = (side: Side): Axis => side[0] as Axis;
const other = (axis: Axis): Axis => axis === 'x' ? 'y' : 'x';
const overlapOf = (a: PanelBox, b: PanelBox, along: Axis) => Math.min(a.max[along], b.max[along]) - Math.max(a.min[along], b.min[along]);

/** The panels across one side of a panel, nearest first. */
function across(box: PanelBox, side: Side, boxes: readonly PanelBox[]): Neighbour[] {
  const axis = axisOf(side), along = other(axis), forward = side.endsWith('+');
  return boxes.flatMap((other): Neighbour[] => {
    if (other.id === box.id) return [];
    const gap = forward ? other.min[axis] - box.max[axis] : box.min[axis] - other.max[axis], overlap = overlapOf(box, other, along);
    return gap >= -SAME && gap <= SUPPORT_WIDTH + SAME && overlap > SAME ? [{ id: other.id, gap: Math.max(0, gap), overlap }] : [];
  }).sort((a, b) => a.gap - b.gap || b.overlap - a.overlap);
}

/** Each panel with its spans, the panels across each of its sides, and which sides are continuous. */
export function slabContinuity(outlines: readonly SlabOutline[]): PanelContinuity[] {
  const boxes = outlines.map(boxOf);
  return boxes.map((box) => {
    const neighbours = Object.fromEntries(SIDES.map((side) => [side, across(box, side, boxes)])) as Record<Side, Neighbour[]>;
    const length = (side: Side) => box.max[other(axisOf(side))] - box.min[other(axisOf(side))];
    const continuous = Object.fromEntries(SIDES.map((side) => [side, neighbours[side].reduce((sum, item) => sum + item.overlap, 0) >= CONTINUOUS_SHARE * length(side) - SAME])) as Record<Side, boolean>;
    return { box, span: { x: box.max.x - box.min.x, y: box.max.y - box.min.y }, neighbours, continuous };
  });
}

/** A span of a continuous strip: its panel and where it runs along the strip's axis, between the faces of its supports. */
export interface StripSpan { id: string; label: string; from: number; to: number }
/** Joists that run on over several panels along one axis: their spans in order, and which of them is the panel the strip is for. */
export interface SlabStrip { axis: Axis; spans: readonly StripSpan[]; own: number }

/**
 * The strip of each one-way panel: its joists run along the axis it spans and go on, across either end, into the panel
 * there that spans the same way and faces most of the band they run in, and on from it while the band lasts; a panel
 * across that spans the other way, or none, ends them. A panel faced by several is in the strips of each of them, so
 * every panel is designed with the joists that go on into it.
 */
export function slabStrips(continuity: readonly PanelContinuity[], spans: ReadonlyMap<string, Axis>): SlabStrip[] {
  const byId = new Map(continuity.map((item) => [item.box.id, item]));
  return continuity.flatMap((item): SlabStrip[] => {
    const axis = spans.get(item.box.id);
    if (!axis) return [];
    const across = axis === 'x' ? 'y' : 'x', seen = new Set([item.box.id]);
    // From the panel on, one way: the band its joists run in narrows to what each panel beyond still faces.
    const walk = (side: Side) => {
      const found: PanelContinuity[] = [];
      let current = item, band = [item.box.min[across], item.box.max[across]] as [number, number];
      for (;;) {
        const next = current.neighbours[side].flatMap((neighbour) => {
          const other = byId.get(neighbour.id);
          if (!other || seen.has(neighbour.id) || spans.get(neighbour.id) !== axis) return [];
          const overlap = Math.min(band[1], other.box.max[across]) - Math.max(band[0], other.box.min[across]);
          return overlap > SAME ? [{ other, overlap }] : [];
        }).sort((a, b) => b.overlap - a.overlap)[0];
        if (!next) return found;
        seen.add(next.other.box.id); found.push(next.other); current = next.other;
        band = [Math.max(band[0], next.other.box.min[across]), Math.min(band[1], next.other.box.max[across])];
      }
    };
    const before = walk(`${axis}-`).reverse(), after = walk(`${axis}+`), run = [...before, item, ...after];
    return [{ axis, own: before.length, spans: run.map((panel) => ({ id: panel.box.id, label: panel.box.label, from: panel.box.min[axis], to: panel.box.max[axis] })) }];
  });
}
