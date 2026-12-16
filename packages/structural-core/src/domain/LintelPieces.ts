import type { SpatialLintelFrameElement } from './types.js';

/**
 * A lintel as the engines build it: one bar from face to face, or, where something rests on it between them (a stair,
 * as on the central beam of axis A in San Bartolomé, 2006), one bar between each two of its nodes. The first piece
 * keeps its id, its start and its arm there; the last, its end and its arm there; each its release only where the
 * lintel has it. `parentId` is the lintel's.
 */
export interface LintelPiece extends SpatialLintelFrameElement { parentId: string; first: boolean; last: boolean }

export function lintelPieces(lintel: SpatialLintelFrameElement): LintelPiece[] {
  const through = lintel.throughNodeIds ?? [];
  if (!through.length) return [{ ...lintel, parentId: lintel.id, first: true, last: true }];
  const nodes = [lintel.startNodeId, ...through, lintel.endNodeId], { startArmId, endArmId, throughNodeIds: _through, ...rest } = lintel;
  return nodes.slice(1).map((endNodeId, k) => {
    const first = k === 0, last = k === nodes.length - 2;
    return {
      ...rest, parentId: lintel.id, first, last,
      id: first ? lintel.id : `${lintel.id}#${k + 1}`, startNodeId: nodes[k]!, endNodeId,
      ...(first && startArmId ? { startArmId } : {}), ...(last && endArmId ? { endArmId } : {}),
      releases: { inPlaneMomentStart: first && lintel.releases.inPlaneMomentStart, inPlaneMomentEnd: last && lintel.releases.inPlaneMomentEnd },
    };
  });
}
