import { lintelSection, type SpatialStructuralModel } from '@app-alba/structural-core';
import { Polygon } from '@app-alba/analysis-core';
import type { AnalysisWallSummary, AnalyticalBarKind, AnalyticalFrame, AnalyticalModelGraph, LintelSection } from '../shared/contracts.js';

/**
 * The section each lintel of the model is analysed with, sills apart: its outline and what it is, from the slab it was
 * given, and the properties the engines took, the very ones of its equivalent section where it has one.
 */
export function modelLintelSections(model: SpatialStructuralModel): LintelSection[] {
  return model.lintels.filter((lintel) => lintel.role !== 'sill').map((lintel) => {
    const { shape: { ring, kind }, properties } = lintelSection(lintel.width, lintel.depth, lintel.slab, lintel.id), outline = new Polygon(ring);
    const p = lintel.equivalentSection ?? properties;
    const suffix = `:${lintel.levelId}`;
    return { id: lintel.id, tag: lintel.id.endsWith(suffix) ? lintel.id.slice(0, -suffix.length) : lintel.id, levelId: lintel.levelId, kind,
      width: lintel.width, depth: lintel.depth, flanges: lintel.slab ? [lintel.slab.sides[0], lintel.slab.sides[1]] : [0, 0],
      polygon: ring.map(({ x, y }) => ({ x, y })), centroid: { x: outline.Cx(), y: outline.Cy() },
      properties: { area: p.area, as2: p.as2, as3: p.as3, i22: p.i22, i33: p.i33, torsion: p.torsion } };
  });
}
const FRAME_KIND = { column: 'frame-column', beam: 'frame-beam', brace: 'frame-brace', 'rigid-link': 'frame-link', stair: 'stair' } as const;
/** A rectangle of the same A and I around the bar (the true one for a rectangular section); the solver reads the section itself. */
const frameSection = (f: NonNullable<SpatialStructuralModel['frames']>[number]): NonNullable<AnalyticalFrame['section']> => ({
    width: Math.sqrt(12 * f.section.i22 / f.section.area), depth: Math.sqrt(12 * f.section.i33 / f.section.area), direction: 'x', ...(f.angle === undefined ? {} : { angle: f.angle }),
});
/** Presentation mapping only: the bars the engines solve, back in the coordinates of the plan. */
export function modelGraph(model: SpatialStructuralModel, translation: { x: number; y: number }): AnalyticalModelGraph {
    const nodes = new Map(model.nodes.map(n => [n.id, n]));
    const point = (id: string) => { const n = nodes.get(id)!; return { x: n.x - translation.x, y: n.y - translation.y, z: n.z }; };
    const frame = (id: string, kind: AnalyticalBarKind, levelId: string, wallId: string | undefined, a: string, b: string, section?: AnalyticalFrame['section'], inPlane?: AnalyticalFrame['inPlane']): AnalyticalFrame => ({
        id, kind, levelId, ...(wallId ? { wallId } : {}), startNodeId: a, endNodeId: b, start: point(a), end: point(b),
        ...(section ? { section } : {}), ...(inPlane ? { inPlane } : {}),
    });
    const sectionOf = (member: { width: number; depth: number; direction: 'x' | 'y'; displayBottomOffset?: number }) => ({
        width: member.width, depth: member.depth, direction: member.direction,
        ...(member.displayBottomOffset === undefined ? {} : { bottomOffset: member.displayBottomOffset }),
    });
    return {
        baseElevation: model.baseElevation,
        frames: [
            ...model.wallPiers.map(f => frame(f.id, f.direction === 'x' ? 'wall-x' : 'wall-y', f.levelId, f.wallId, f.startNodeId, f.endNodeId, sectionOf({ width: f.section.displayThickness, depth: f.section.displayLength, direction: f.direction }), { area: f.section.area, inertia: f.section.bendingInertia })),
            ...model.rigidArms.map(f => frame(f.id, 'arm', f.levelId, f.wallId, f.centerNodeId, f.faceNodeId, sectionOf(f))),
            ...model.lintels.map(f => frame(f.id, f.role ?? 'lintel', f.levelId, undefined, f.startNodeId, f.endNodeId, sectionOf(f))),
            ...(model.sillFrames ?? []).map(f => frame(f.id, 'sill', f.levelId, f.wallId, f.startNodeId, f.endNodeId, sectionOf(f))),
            ...(model.frames ?? []).map(f => ({ ...frame(f.id, FRAME_KIND[f.role], f.levelId, undefined, f.startNodeId, f.endNodeId, f.role === 'rigid-link' ? undefined : frameSection(f)), memberId: f.frameId })),
        ],
        ...(model.shells ? { panels: model.shells.panels.map((panel) => ({ id: panel.id, wallId: panel.wallId, levelId: panel.levelId, thickness: panel.thickness,
            direction: model.shells!.cuts.find((cut) => cut.wallId === panel.wallId)?.direction ?? 'x', nodeIds: panel.nodeIds, corners: panel.nodeIds.map(point) })) } : {}),
        masters: model.floorConstraints.map(f => ({ levelId: f.levelId, nodeId: f.masterNodeId, ...point(f.masterNodeId) })),
        supports: model.fixedNodeIds.map(point),
    };
}

/** Presentation mapping only: analytical coordinates back to the original plan. */
export function modelWallSummary(model: SpatialStructuralModel, translation: {
    x: number;
    y: number;
}): AnalysisWallSummary[] {
    const nodes = new Map(model.nodes.map(n => [n.id, n]));
    // A wall of shells where its cut is: its length its foot's, its thickness its panels'.
    if (model.shells) return model.shells.cuts.map((cut) => {
        const foot = cut.nodeIds.map((id) => nodes.get(id)!), along = foot.map((node) => cut.direction === 'x' ? node.x : node.y);
        const thickness = model.shells!.panels.find((panel) => panel.wallId === cut.wallId)?.thickness ?? 0;
        return { id: cut.wallId, levelId: cut.levelId, direction: cut.direction, center: { x: cut.centroid.x - translation.x, y: cut.centroid.y - translation.y }, length: Math.max(...along) - Math.min(...along), thickness };
    });
    return model.wallPiers.map(p => { const node = nodes.get(p.startNodeId)!; return { id: p.wallId, levelId: p.levelId, direction: p.direction, center: { x: node.x - translation.x, y: node.y - translation.y }, length: p.section.displayLength, thickness: p.section.displayThickness }; });
}
