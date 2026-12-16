/** Scene data the 3D views take: a copy of the types of @app-alba/editor-3d, without the renderer. */

import type { GeometryEntity, Point } from '@app-alba/editor-core';

export interface ScenePoint {x:number;y:number;z:number}
export interface ResultCurve {id:string;levelId:string;entityId?:string;points:readonly ScenePoint[];baseline?:readonly ScenePoint[];values:readonly number[];color:string}
/** Coordinates come from the caller's actual output stations. There is no force recovery here. */
export function curveSegments(curve:ResultCurve):readonly (readonly [ScenePoint,ScenePoint])[]{if(curve.points.length!==curve.values.length||curve.values.some(v=>!Number.isFinite(v)))throw new Error('Invalid result curve');return curve.points.slice(1).map((p,i)=>[curve.points[i]!,p] as const);}

/** A bar of an analytical model. The host gives its coordinates and, when deformed, how each end moves. */
export interface SceneBar {
  id: string;
  start: ScenePoint;
  end: ScenePoint;
  color: string;
  /** On-screen thickness, in pixels. */
  width: number;
  /** Absent: it cannot be selected. */
  selectId?: string;
  displacement?: { start: ScenePoint; end: ScenePoint };
}

export interface SceneMarker {
  id: string;
  kind: 'node' | 'support';
  point: ScenePoint;
  color: string;
  displacement?: ScenePoint;
}

/** Two points per bar, moved at the given scale. */
export function barPositions(bars: readonly SceneBar[], scale: number): Float32Array {
  const positions = new Float32Array(bars.length * 6);
  bars.forEach((bar, index) => {
    const a = bar.displacement?.start, b = bar.displacement?.end;
    positions.set([bar.start.x + scale * (a?.x ?? 0), bar.start.y + scale * (a?.y ?? 0), bar.start.z + scale * (a?.z ?? 0),
      bar.end.x + scale * (b?.x ?? 0), bar.end.y + scale * (b?.y ?? 0), bar.end.z + scale * (b?.z ?? 0)], index * 6);
  });
  return positions;
}

/** A fixed support: a flat block under the foot of the wall, drawn by its edges. Two points per line. */
export function fixedSupportPositions(points: readonly ScenePoint[], half: number, height = half): Float32Array {
  const edges = (p: ScenePoint) => {
    const corner = (x: number, y: number, z: number) => [p.x + x * half, p.y + y * half, p.z - z * height];
    const top = [corner(-1, -1, 0), corner(1, -1, 0), corner(1, 1, 0), corner(-1, 1, 0)];
    const bottom = [corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)];
    return [0, 1, 2, 3].flatMap((i) => { const j = (i + 1) % 4; return [top[i]!, top[j]!, bottom[i]!, bottom[j]!, top[i]!, bottom[i]!]; }).flat();
  };
  return new Float32Array(points.flatMap(edges));
}

export function markerPositions(markers: readonly SceneMarker[], scale: number): Float32Array {
  const positions = new Float32Array(markers.length * 3);
  markers.forEach((marker, index) => {
    const d = marker.displacement;
    positions.set([marker.point.x + scale * (d?.x ?? 0), marker.point.y + scale * (d?.y ?? 0), marker.point.z + scale * (d?.z ?? 0)], index * 3);
  });
  return positions;
}

export interface SolidEntity extends GeometryEntity {
    elevation: number;
    height: number;
    color: string;
    opacity?: number;
    levelId: string;
    /** A bar in space, not an extrusion of its plan (an inclined brace): a box of width × depth from start to end. */
    member?: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number }; width: number; depth: number };
    displacement?: {
        bottom: Point;
        top: Point;
        bottomRotation?: number;
        topRotation?: number;
    };
}

export interface SceneDisplacements {
    solids: ReadonlyMap<string, NonNullable<SolidEntity['displacement']>>;
    bars: ReadonlyMap<string, NonNullable<SceneBar['displacement']>>;
    markers: ReadonlyMap<string, ScenePoint>;
    /** The colour of a solid or a bar at that moment, by its id; the others keep their own. Absent: none changes. */
    colors?: ReadonlyMap<string, string>;
}

export interface SceneTimeline {
    /** Asked every frame: the same object while nothing has moved. */
    current(): SceneDisplacements;
}

