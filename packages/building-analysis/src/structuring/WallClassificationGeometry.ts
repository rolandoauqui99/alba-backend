import { maxWidth, ringArea, segmentDistance, toSegments, type Ring, type TributaryAnalysisResult } from '@app-alba/analysis-core';
import type { WallClassificationInput, WallRole } from './WallClassifier.js';

export interface ClassifiableWall {
  handle: string;
  tag: string | null;
  ring: Ring;
}

/** Measures each wall against the floor's slabs and tributary partition already computed for metering. */
export function wallClassificationInputs(
  walls: readonly ClassifiableWall[],
  tributary: TributaryAnalysisResult,
  options: { contactTolerance: number; declaredRoles?: ReadonlyMap<string, WallRole> },
): WallClassificationInput[] {
  const tributaryArea = new Map<string, number>();
  for (const cell of tributary.slabs.flatMap((slab) => slab.cells)) {
    tributaryArea.set(cell.supportHandle, (tributaryArea.get(cell.supportHandle) ?? 0) + cell.area);
  }
  const slabEdges = tributary.slabs.map((slab) => toSegments(slab.slabPolygon));
  return walls.map((wall) => {
    const edges = toSegments(wall.ring);
    const touchesSlab = (tributaryArea.get(wall.handle) ?? 0) > 0
      || slabEdges.some((slab) => slab.some((a) => edges.some((b) => segmentDistance(a, b) <= options.contactTolerance)));
    const declared = options.declaredRoles?.get(wall.tag ?? wall.handle);
    // Mean thickness is robust to short edges left by collinear or repeated vertices.
    const length = maxWidth(wall.ring);
    return {
      id: wall.handle,
      tag: wall.tag,
      length,
      thickness: length > 0 ? Math.abs(ringArea(wall.ring)) / length : 0,
      tributaryArea: tributaryArea.get(wall.handle) ?? 0,
      touchesSlab,
      ...(declared ? { declaredRole: declared } : {}),
    };
  });
}
