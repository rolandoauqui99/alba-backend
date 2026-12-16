import { snap } from '../geometry/Snapping.js';
import type { SpatialStructuralModel, SpatialFloorConstraint, SpatialLoadCaseInput, SpatialLevelInput } from '../domain/types.js';
/** Shared nodal mapping for initial assembly and subsequent load assignment. */
export function spatialLevelLoads(floors: readonly SpatialFloorConstraint[], cases: readonly SpatialLoadCaseInput[]) {
    const byId = new Map(floors.map(f => [f.levelId, f]));
    return cases.flatMap(c => c.levelLoads.map(load => { const floor = byId.get(load.levelId); if (!floor)
        throw new Error('Unknown load level ' + load.levelId); return { caseId: c.id, levelId: load.levelId, nodeId: floor.masterNodeId, fx: load.fx, fy: load.fy, mz: load.mz ?? 0 }; }));
}
/** Assign actions and diaphragm references without rebuilding members, sections or connections. */
export function withSpatialModelReferences(model: SpatialStructuralModel, levels: readonly SpatialLevelInput[], tolerance: number): SpatialStructuralModel {
    const byId = new Map(levels.map(l => [l.id, l]));
    if (byId.size !== model.floorConstraints.length || model.floorConstraints.some(f => !byId.has(f.levelId)))
        throw new Error('Prepared model levels do not match analysis levels');
    if (!(tolerance > 0))
        throw new RangeError('Invalid model coordinate tolerance');
    return { ...model, nodes: model.nodes.map(n => { if (n.role !== 'diaphragm-master')
            return n; const l = byId.get(n.levelId)!; return { ...n, x: snap(l.centerOfMass.x, tolerance), y: snap(l.centerOfMass.y, tolerance) }; }) };
}

/** Force assignment never changes nodes, members or diaphragm constraints. */
export function withSpatialModelActions(model:SpatialStructuralModel,cases:readonly SpatialLoadCaseInput[]):SpatialStructuralModel {
 return {...model,loads:spatialLevelLoads(model.floorConstraints,cases),loadCaseIds:cases.map(c=>c.id)};
}
/** Compatibility facade for callers that explicitly request both operations. */
export function withSpatialModelLoads(model:SpatialStructuralModel,levels:readonly SpatialLevelInput[],cases:readonly SpatialLoadCaseInput[],tolerance:number):SpatialStructuralModel {
 return withSpatialModelActions(withSpatialModelReferences(model,levels,tolerance),cases);
}
