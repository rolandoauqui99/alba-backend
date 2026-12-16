import type { SpatialStaticAnalysisResult } from '../domain/types.js';

/** Signed wall actions in common report units, compared without mixing levels or stations. */
export function compareCsiEngines(first: SpatialStaticAnalysisResult, second: SpatialStaticAnalysisResult, relativeTolerance = 0.05, absoluteTolerance = 1e-6) {
  if (first.engine === second.engine || first.modelId !== second.modelId) throw new Error('Engine comparison requires distinct solvers and the same model.');
  if (first.cases.length !== second.cases.length) throw new Error('Engine comparison requires the same cases.');
  const rows = first.cases.flatMap(a => {
    const b = second.cases.find(c => c.caseId === a.caseId);
    if (!b || b.wallActions.length !== a.wallActions.length) throw new Error(`Missing case or walls in ${second.engine}/${a.caseId}.`);
    return a.wallActions.flatMap(wall => {
      const other = b.wallActions.find(w => w.wallId === wall.wallId && w.levelId === wall.levelId && w.direction === wall.direction && w.station === wall.station);
      if (!other) throw new Error(`Missing wall ${wall.wallId}/${wall.levelId} in ${second.engine}.`);
      return (['shear', 'moment', 'axial'] as const).map(quantity => {
        const valueA = wall[quantity], valueB = other[quantity];
        const absoluteDifference = Math.abs(valueA - valueB);
        const relativeDifference = absoluteDifference / Math.max(Math.abs(valueA), Math.abs(valueB), absoluteTolerance);
        return { caseId: a.caseId, wallId: wall.wallId, levelId: wall.levelId, direction: wall.direction, quantity,
          valueA, valueB, absoluteDifference, relativeDifference,
          withinTolerance: Number.isFinite(absoluteDifference) && (absoluteDifference <= absoluteTolerance || relativeDifference <= relativeTolerance) };
      });
    });
  });
  return { engineA: first.engine, engineB: second.engine, relativeTolerance, absoluteTolerance, rows,
    allWithinTolerance: rows.length > 0 && rows.every(row => row.withinTolerance) && [first, second].every(r => r.cases.every(c => c.converged)),
    maximumRelativeDifference: rows.reduce((max, row) => row.absoluteDifference > absoluteTolerance ? Math.max(max, row.relativeDifference) : max, 0) };
}
