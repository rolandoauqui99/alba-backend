import type { BuildingPlanGeometry, Point2, StructuralModelResult } from '../../shared/contracts.js';
import type { PlanObject } from '../project/geometry.js';
import { RESULT_CATEGORY } from '../project/planCatalog.js';

export interface PlanShape {
  id: string;
  /** The project object it draws; analytic footprints of a model have none. */
  handle?: string;
  /** What the object is called, when it is not its id. */
  label?: string;
  kind: string;
  color?:string;
  lineType?:'continuous'|'dashed'|'center';lineWeight?:number;opacity?:number;
  closed?: boolean;
  panelId?:string;
  direction?: 'x' | 'y';
  points: readonly Point2[];
}

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export function objectShapes(objects: readonly PlanObject[]): PlanShape[] {
  return objects.map((object) => ({
    id: object.category === RESULT_CATEGORY ? object.name : object.handle,
    handle: object.handle,
    label: object.name,
    kind: object.category,
    color:object.color,
    ...(object.lineType?{lineType:object.lineType}:{}),...(object.lineWeight!==undefined?{lineWeight:object.lineWeight}:{}),...(object.opacity!==undefined?{opacity:object.opacity}:{}),
    closed: object.closed,
    ...(object.direction ? { direction: object.direction } : {}),
    points: object.points,
  }));
}

/**
 * Drawing-coordinate plan of one level from results: the polygons of a verification when there
 * are any, otherwise the analytical wall footprints of the model.
 */
export function planShapes(plan: Pick<BuildingPlanGeometry, 'walls' | 'lintels' | 'slabs'> | undefined, analysis: Pick<StructuralModelResult,'levels'|'walls'> | undefined, levelId: string | undefined): PlanShape[] {
  if (plan) {
    return [
      ...plan.slabs.map((points, index) => ({ id: `slab-${index}`, kind: 'slab' as const, points })),
      ...plan.lintels.map((points, index) => ({ id: `lintel-${index}`, kind: 'lintel' as const, points })),
      ...plan.walls.map((wall) => ({ id: wall.tag, kind: 'wall' as const, direction: wall.direction, points: wall.points })),
    ];
  }
  if (!analysis) return [];
  const level = levelId ?? analysis.levels[0]?.id;
  return analysis.walls.filter((wall) => wall.levelId === level).map((wall) => {
    const half = wall.direction === 'x' ? { x: wall.length / 2, y: wall.thickness / 2 } : { x: wall.thickness / 2, y: wall.length / 2 };
    const { x, y } = wall.center;
    return { id: wall.id, kind: 'wall' as const, direction: wall.direction, points: [
      { x: x - half.x, y: y - half.y }, { x: x + half.x, y: y - half.y }, { x: x + half.x, y: y + half.y }, { x: x - half.x, y: y + half.y },
    ] };
  });
}

export function boundsOf(shapes: readonly PlanShape[], extra: readonly Point2[] = []): Bounds | undefined {
  const points = [...shapes.flatMap((shape) => shape.points), ...extra];
  if (!points.length) return undefined;
  return {
    minX: Math.min(...points.map((point) => point.x)), maxX: Math.max(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)), maxY: Math.max(...points.map((point) => point.y)),
  };
}

export interface DiaphragmMotion { ux: number; uy: number; rz: number; center: Point2 }

/** Rigid-diaphragm kinematics for display: translation plus rotation about the center of mass. */
export function displacePoint(point: Point2, motion: DiaphragmMotion, scale: number): Point2 {
  return {
    x: point.x + scale * (motion.ux - motion.rz * (point.y - motion.center.y)),
    y: point.y + scale * (motion.uy + motion.rz * (point.x - motion.center.x)),
  };
}

/** Magnification that makes the largest plan displacement about 8 % of the plan size. */
export function automaticScale(shapes: readonly PlanShape[], motion: DiaphragmMotion, bounds: Bounds): number {
  const largest = Math.max(0, ...shapes.flatMap((shape) => shape.points).map((point) => {
    const moved = displacePoint(point, motion, 1);
    return Math.hypot(moved.x - point.x, moved.y - point.y);
  }));
  const size = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  return largest > 0 ? 0.08 * size / largest : 1;
}

export function pathOf(points: readonly Point2[], closed = true): string {
  // SVG y grows downward; the plan is drawn with y upward.
  return points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${-point.y}`).join(' ') + (closed ? ' Z' : '');
}


/** Length of a closed straight-edged contour in the same coordinates as its points. */
export function contourPerimeter(points: readonly Point2[]): number {
  if(points.length<2)return 0;
  return points.reduce((sum,point,index)=>{
    const next=points[(index+1)%points.length]!;
    return sum+Math.hypot(next.x-point.x,next.y-point.y);
  },0);
}
