import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compactCsvRows, csvFilesEnabled, writeReportTable, ReportTable } from '@app-alba/reporting';
import { compareWallTags } from '@app-alba/analysis-core';
import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core/domain/types';
import type { FrameStation, SixForces } from '@app-alba/structural-core/domain/DetailedAnalysisResults';

export const etabsReportFiles = [
  '01-desplazamientos-pisos.csv', '02-desplazamientos-nodos.csv', '03-derivas-muros.csv',
  '04-derivas-maximas-pisos.csv', '05-reacciones-apoyos.csv', '06-reacciones-globales.csv',
  '07-resultantes-entrepiso.csv', '08-muros-extremos.csv', '09-dinteles-soleras-extremos.csv',
  '10-diagramas-estaciones.csv', 'LEEME.txt', '11-muros-x-dominantes.csv', '12-muros-y-dominantes.csv',
] as const;

/** Remove only reports owned by this exporter so failed reruns cannot expose stale tables. */
export async function clearEtabsReports(directory: string): Promise<void> {
  if (!directory.trim()) throw new Error('Configure etabsReportsDirectory.');
  if (!csvFilesEnabled()) return;
  await Promise.all(etabsReportFiles.map(file => rm(join(directory, file), { force: true })));
}

/** Input is already converted by StructuralResultUnits. CSVs retain signed numbers, no display rounding. */
export async function exportEtabsResultsCsv(analysis: SpatialStaticAnalysisResult, options: {
  outputDirectory: string; id: string; labels: { force: string; length: string; moment: string };
}): Promise<Record<string, string>> {
  if (!['etabs', 'sap2000'].includes(analysis.engine) || !analysis.cases.length || analysis.cases.some(c => !c.converged || !c.details)) {
    throw new Error('Detailed ETABS reports require converged cases with complete detail results.');
  }
  const { force: F, length: L, moment: M } = options.labels;
  const sixHeader = [`Fx_${F}`, `Fy_${F}`, `Fz_${F}`, `Mx_${M}`, `My_${M}`, `Mz_${M}`];
  const six = (value: SixForces) => [value.fx, value.fy, value.fz, value.mx, value.my, value.mz];
  const frameHeader = ['caso', 'nivel', 'tipo', 'muro', 'elemento_csi', 'extremo', `estacion_${L}`,
    `P_${F}`, `V2_${F}`, `V3_${F}`, `T_${M}`, `M2_${M}`, `M3_${M}`];
  const frameValues = (caseId: string, row: FrameStation, end: string) => [caseId, row.levelId, row.kind, row.wallId,
    row.etabsName, end, row.station, row.p, row.v2, row.v3, row.t, row.m2, row.m3];
  const tables: (string | number)[][][] = [
    [['caso', 'nivel', 'nodo_maestro', `x_${L}`, `y_${L}`, `z_${L}`, `ux_${L}`, `uy_${L}`, 'rz_rad']],
    [['caso', 'nivel', 'muro', 'rol', 'nodo_csi', `x_${L}`, `y_${L}`, `z_${L}`, `ux_${L}`, `uy_${L}`, `uz_${L}`, 'rx_rad', 'ry_rad', 'rz_rad']],
    [['caso', 'nivel', 'muro', `altura_${L}`, `despl_rel_x_${L}`, `despl_rel_y_${L}`, 'deriva_x', 'deriva_y']],
    [['caso', 'nivel', 'muro_deriva_max_x', 'deriva_max_x', 'muro_deriva_max_y', 'deriva_max_y']],
    [['caso', 'muro', 'nodo_csi', `x_${L}`, `y_${L}`, `z_${L}`, ...sixHeader]],
    [['caso', `x_ref_${L}`, `y_ref_${L}`, `z_ref_${L}`, ...sixHeader, 'error_equilibrio_horizontal']],
    [['caso', 'nivel', `z_corte_${L}`, ...sixHeader]],
    [frameHeader], [frameHeader],
    [['caso', 'nivel', 'tipo', 'muro', 'elemento_csi', `estacion_${L}`, `P_${F}`, `V2_${F}`, `V3_${F}`, `T_${M}`, `M2_${M}`, `M3_${M}`]],
  ];
  const compare = (a: { levelId: string; wallId?: string }, b: { levelId: string; wallId?: string }) =>
    a.levelId.localeCompare(b.levelId, undefined, { numeric: true }) || compareWallTags(a.wallId ?? '', b.wallId ?? '');
  for (const c of analysis.cases) {
    const d = c.details!;
    for (const row of [...d.nodes].sort(compare)) {
      if (row.role === 'diaphragm-master') tables[0]!.push([c.caseId, row.levelId, row.nodeId, row.x, row.y, row.z, row.ux, row.uy, row.rz]);
      tables[1]!.push([c.caseId, row.levelId, row.wallId, row.role, row.etabsName,
        row.x, row.y, row.z, row.ux, row.uy, row.uz, row.rx, row.ry, row.rz]);
    }
    for (const row of [...d.drifts].sort(compare)) tables[2]!.push([c.caseId, row.levelId, row.wallId, row.height, row.deltaX, row.deltaY, row.driftX, row.driftY]);
    for (const level of [...new Set(d.drifts.map(row => row.levelId))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      const rows = d.drifts.filter(row => row.levelId === level);
      const x = rows.reduce((a, b) => Math.abs(a.driftX) >= Math.abs(b.driftX) ? a : b);
      const y = rows.reduce((a, b) => Math.abs(a.driftY) >= Math.abs(b.driftY) ? a : b);
      tables[3]!.push([c.caseId, level, x.wallId, Math.abs(x.driftX), y.wallId, Math.abs(y.driftY)]);
    }
    for (const row of [...d.supportReactions].sort((a, b) => compareWallTags(a.wallId, b.wallId))) {
      tables[4]!.push([c.caseId, row.wallId, row.etabsName, row.x, row.y, row.z, ...six(row)]);
    }
    tables[5]!.push([c.caseId, d.baseReactionPoint.x, d.baseReactionPoint.y, d.baseReactionPoint.z, ...six(d.baseReaction), c.equilibriumError]);
    for (const row of [...d.storySections].sort(compare)) tables[6]!.push([c.caseId, row.levelId, row.z, ...six(row)]);
    const groups = new Map<string, FrameStation[]>();
    for (const row of d.frameStations) {
      const group = groups.get(row.frameId) ?? []; group.push(row); groups.set(row.frameId, group);
    }
    const kindOrder = { wall: 0, lintel: 1, solera: 2, sill: 3 };
    for (const group of [...groups.values()].sort((a, b) => a[0]!.levelId.localeCompare(b[0]!.levelId, undefined, { numeric: true })
      || kindOrder[a[0]!.kind] - kindOrder[b[0]!.kind] || compareWallTags(a[0]!.wallId, b[0]!.wallId)
      || a[0]!.frameId.localeCompare(b[0]!.frameId, undefined, { numeric: true }))) {
      group.sort((a, b) => a.station - b.station || a.elementStation - b.elementStation);
      const first = group[0]!; const last = group.at(-1)!;
      tables[first.kind === 'wall' ? 7 : 8]!.push(frameValues(c.caseId, first, first.kind === 'wall' ? 'base' : 'primera_estacion'));
      tables[first.kind === 'wall' ? 7 : 8]!.push(frameValues(c.caseId, last, first.kind === 'wall' ? 'cabeza' : 'ultima_estacion'));
      for (const row of group) tables[9]!.push([c.caseId, row.levelId, row.kind, row.wallId, row.etabsName,
        row.station, row.p, row.v2, row.v3, row.t, row.m2, row.m3]);
    }
  }
  const directory = options.outputDirectory;
  if (!directory.trim()) throw new Error('An explicit detailed-report directory is required.');
  if (csvFilesEnabled()) await mkdir(directory, { recursive: true });
  const paths: Record<string, string> = {};
  // Build/validate every table before writing any of them.
  const product = analysis.engine.toUpperCase();
  const reportTables = tables.map(rows => new ReportTable(compactCsvRows(rows)));
  // Both CSI engines publish the same essential checks.
  const essential=new Set([0,3,5,6]);
  for (let i = 0; i < reportTables.length; i++) {
    if(!essential.has(i))continue;
    paths[etabsReportFiles[i]!] = await writeReportTable(reportTables[i]!.rows, { outputDirectory: directory, fileName: etabsReportFiles[i]! });
  }
  const readmePath = join(directory, 'LEEME.txt');
  if (csvFilesEnabled()) await writeFile(readmePath, `REPORTES ${product} - ${options.id}
Unidades: fuerza ${F}; longitud ${L}; momento ${M}.
11/12: Ve y Me dominantes por muro y nivel, agrupados por direccion del muro.
Son maximos absolutos independientes entre todos los casos analizados, tomados en la base de cada muro de cada entrepiso; no necesariamente son simultaneos.
X: V2/M3. Y: V3/M2. Son resultados elasticos de las cargas configuradas, sin conversion automatica a Vu/Mu de diseno.
01: desplazamientos de pisos. 04: derivas maximas entre los ejes de muros modelados (no necesariamente los bordes de losa).
06: reacciones globales y equilibrio. 07: resultantes firmadas por entrepiso.
Las derivas no incluyen amplificacion normativa de desplazamientos.
`, 'utf8');
  if (csvFilesEnabled()) paths['LEEME.txt'] = readmePath;
  return paths;
}
