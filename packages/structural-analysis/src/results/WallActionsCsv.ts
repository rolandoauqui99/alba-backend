import { csvTable, compactCsvRows } from '@app-alba/reporting';
import { compareWallTags } from '@app-alba/analysis-core';
import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core/domain/types';

interface Results { openSees: SpatialStaticAnalysisResult | null; etabs: SpatialStaticAnalysisResult | null; sap2000?: SpatialStaticAnalysisResult | null }

/** Wide table retained for reviewing V22/M33 by wall and level. Values are already converted. */
export function wallActionsRows(result: Results, levelIds: readonly string[], labels = { force: 'kN', moment: 'kN-m' }, caseNames = { x: 'SX', y: 'SY' }): (string|number)[][] {
  const rows: (string | number)[][] = [['motor', 'caso', 'direccion', 'muro',
    ...levelIds.flatMap(id => [`${id}_V_plano_${labels.force}`, `${id}_M_plano_${labels.moment}`])]];
  for (const analysis of [result.openSees, result.etabs, result.sap2000]) {
    if (!analysis) continue;
    for (const direction of ['x', 'y'] as const) {
      const loadCase = analysis.cases.find(item => item.caseId === caseNames[direction]);
      if (!loadCase?.converged) continue;
      const actions = loadCase.wallActions.filter(action => action.direction === direction);
      const wallIds = [...new Set(actions.map(action => action.wallId))].sort(compareWallTags);
      for (const id of wallIds) rows.push([analysis.engine, loadCase.caseId, direction, id, ...levelIds.flatMap<string | number>(level => {
        const action = actions.find(item => item.wallId === id && item.levelId === level);
        return action ? [action.shear, action.moment] : ['', ''];
      })]);
    }
  }
  return compactCsvRows(rows);
}

/** All walls in both cases; magnitudes at each story's lower end, never foundation totals. */
export function wallActionsDetailRows(analyses: readonly SpatialStaticAnalysisResult[], labels = { force: 'kN', moment: 'kN-m' }): (string|number)[][] {
  const rows: (string | number)[][] = [['motor', 'caso', 'muro', 'nivel', 'direccion', 'estacion', `V_plano_${labels.force}`, `M_plano_${labels.moment}`, `P_${labels.force}`]];
  for (const analysis of analyses) for (const loadCase of analysis.cases) {
    if (!loadCase.converged) continue;
    for (const action of [...loadCase.wallActions].sort((a, b) => a.levelId.localeCompare(b.levelId, undefined, { numeric: true })
      || a.direction.localeCompare(b.direction) || compareWallTags(a.wallId, b.wallId))) rows.push([analysis.engine, loadCase.caseId, action.wallId, action.levelId,
      action.direction, action.station, action.shear, action.moment, action.axial]);
  }
  return compactCsvRows(rows);
}

/** Separate maxima identify their own governing case; do not imply concurrent V/M/P. */
export function wallActionsEnvelopeRows(analyses: readonly SpatialStaticAnalysisResult[], labels = { force: 'kN', moment: 'kN-m' }): (string|number)[][] {
  const rows: (string | number)[][] = [['motor', 'muro', 'nivel', 'direccion', `V_max_${labels.force}`, 'caso_V', `M_max_${labels.moment}`, 'caso_M', `P_max_${labels.force}`, 'caso_P']];
  for (const analysis of analyses) {
    const groups = new Map<string, { caseId: string; action: SpatialStaticAnalysisResult['cases'][number]['wallActions'][number] }[]>();
    for (const loadCase of analysis.cases.filter(item => item.converged)) for (const action of loadCase.wallActions) {
      const key = `${action.wallId}\0${action.levelId}`;
      const group = groups.get(key) ?? []; group.push({ caseId: loadCase.caseId, action }); groups.set(key, group);
    }
    for (const group of [...groups.values()].sort((a, b) => a[0]!.action.levelId.localeCompare(b[0]!.action.levelId, undefined, { numeric: true })
      || a[0]!.action.direction.localeCompare(b[0]!.action.direction) || compareWallTags(a[0]!.action.wallId, b[0]!.action.wallId))) {
      const first = group[0]!.action;
      rows.push([analysis.engine, first.wallId, first.levelId, first.direction,
        ...(['shear', 'moment', 'axial'] as const).flatMap(quantity => {
          const max = group.reduce((a, b) => Math.abs(a.action[quantity]) >= Math.abs(b.action[quantity]) ? a : b);
          return [Math.abs(max.action[quantity]), max.caseId];
        })]);
    }
  }
  return compactCsvRows(rows);
}

/** CSV compatibility adapter over the typed table. */
export function wallActionsCsv(...args:Parameters<typeof wallActionsRows>):string { return csvTable(wallActionsRows(...args)); }

/** CSV compatibility adapter over the typed table. */
export function wallActionsDetailCsv(...args:Parameters<typeof wallActionsDetailRows>):string { return csvTable(wallActionsDetailRows(...args)); }

/** CSV compatibility adapter over the typed table. */
export function wallActionsEnvelopeCsv(...args:Parameters<typeof wallActionsEnvelopeRows>):string { return csvTable(wallActionsEnvelopeRows(...args)); }
