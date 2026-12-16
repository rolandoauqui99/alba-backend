import { editVertex, edges, type GeometryEntity, type Point } from './geometry.js';

/** A contour of any object: the editor knows nothing else about what it is. */
export type EditableContour = Pick<GeometryEntity, 'points' | 'closed'>;
export type ContourHandleKind = 'vertex' | 'edge';

export interface ContourHandle {
  kind: ContourHandleKind;
  /** Vertex, or side starting at that vertex. */
  index: number;
  position: Point;
  /** Which way the handle moves the contour, leaving it; absent when it moves freely. */
  normal?: Point;
}

export interface DragOptions {
  /** A free drag lands on multiples of this; a point taken from the geometry is kept exact. */
  step?: number;
}

/** One way of reshaping a contour. A new kind of handle is a new strategy: nothing else changes. */
export interface ContourHandleStrategy {
  readonly kind: ContourHandleKind;
  handles(contour: EditableContour): readonly ContourHandle[];
  /** The contour with the handle taken to the target. */
  drag(contour: EditableContour, handle: ContourHandle, target: Point, options?: DragOptions): readonly Point[];
  /** The contour after the handle's secondary action; absent where it has none. */
  secondary?(contour: EditableContour, handle: ContourHandle): readonly Point[];
}

const onStep = (value: number, step: number | undefined) => step && step > 0 ? Math.round(value / step) * step : value;
const asEntity = (contour: EditableContour): GeometryEntity => ({ id: 'contour', category: '', layer: '', points: contour.points, closed: contour.closed });

/** Moves one vertex anywhere. */
export const vertexHandles: ContourHandleStrategy = {
  kind: 'vertex',
  handles: ({ points }) => points.map((position, index) => ({ kind: 'vertex', index, position })),
  drag: ({ points }, { index }, target, { step } = {}) => points.map((point, at) => at === index ? { x: onStep(target.x, step), y: onStep(target.y, step) } : point),
  secondary: (contour, { index }) => editVertex(asEntity(contour), index, 'remove').points,
};

/** Twice the signed area: which side of a closed contour is its outside. */
const orientation = (points: readonly Point[]) => points.reduce((sum, point, index) => { const next = points[(index + 1) % points.length]!; return sum + point.x * next.y - next.x * point.y; }, 0);

/** Moves one side across itself, keeping its direction: the sides beside it stretch. */
export const edgeStretchHandles: ContourHandleStrategy = {
  kind: 'edge',
  handles: (contour) => {
    const outward = contour.closed && orientation(contour.points) < 0 ? -1 : 1;
    return edges(asEntity(contour)).flatMap(([a, b], index) => {
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (!length) return [];
      return [{ kind: 'edge' as const, index, position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, normal: { x: outward * dy / length, y: -outward * dx / length } }];
    });
  },
  drag: ({ points }, { index, position, normal }, target, { step } = {}) => {
    if (!normal) return points;
    const across = (point: Point) => point.x * normal.x + point.y * normal.y;
    const offset = onStep(across(target), step) - across(position);
    const end = (index + 1) % points.length;
    return points.map((point, at) => at === index || at === end ? { x: point.x + normal.x * offset, y: point.y + normal.y * offset } : point);
  },
};

/** What any contour offers, in the order it is drawn: later ones take the pointer first. */
export const CONTOUR_HANDLE_STRATEGIES: readonly ContourHandleStrategy[] = [vertexHandles, edgeStretchHandles];
