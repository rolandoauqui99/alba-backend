import { writeReportTable } from '@app-alba/reporting';
import type { AxialLoadResult } from '@app-alba/structural-core/axial/AxialLoadService';
import { StructuralModelUnits, type StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';

export async function exportAxialCsv(axial: AxialLoadResult, options: { id: string; outputDirectory: string; reportUnits: StructuralUnitSelection }) {
  const units = new StructuralModelUnits(options.reportUnits);
  const F = units.forceUnit, L = units.lengthUnit;
  const q = (value: number, f = 0, l = 1) => units.fromQuantity(value, f, l);
  const items = [...new Set(axial.metering.flatMap(row => [...row.additional.keys()]))];
  const weights = [
    ['peso_muro', 'wallWeight'], ['peso_tarrajeo', 'plasterWeight'], ['peso_solera', 'soleraWeight'],
    ['peso_dintel', 'lintelWeight'], ['peso_alfeizar', 'sillWeight'], ['peso_losa', 'slabWeight'],
  ] as const;
  const write = (name: string, rows: (string | number)[][], zeroOnly: readonly string[] = []) => {
    const indexes = rows[0]!.map((header, i) => ({ header, i }))
      .filter(({ header, i }) => !zeroOnly.includes(String(header)) || !rows.slice(1).every(row => row[i] === 0)).map(x => x.i);
    return writeReportTable(rows.map(row => indexes.map(i => row[i]!)), {
      outputDirectory: options.outputDirectory, fileName: `${options.id}-${name}.csv`,
    });
  };
  const componentHeaders = weights.map(([name]) => `${name}_${F}`);
  const areaHeaders = [`area_solera_${L}2`, `area_dintel_${L}2`, `area_alfeizar_${L}2`];
  const serviceMetering = await write('metrado-servicio', [
    ['nivel', 'categoria', 'muro', `longitud_${L}`, `espesor_${L}`, `altura_muro_${L}`, `area_tributaria_${L}2`,
      `longitud_dintel_${L}`, `longitud_alfeizar_${L}`, ...areaHeaders,
      ...componentHeaders, ...items.map(name => `${name}_${F}`), `carga_muerta_${F}`, `carga_viva_100_${F}`, `peso_servicio_${F}`],
    ...axial.metering.filter(row => row.total > 0).map(row => [row.levelId, row.category, row.tag,
      q(row.length), q(row.thickness), q(row.height), q(row.tributaryArea, 0, 2), q(row.lintelLength), q(row.sillLength),
      q(row.soleraArea, 0, 2), q(row.lintelArea, 0, 2), q(row.sillArea, 0, 2),
      ...weights.map(([, key]) => q(row[key], 1, 0)), ...items.map(name => q(row.additional.get(name) ?? 0, 1, 0)),
      q(row.total - row.liveWeight, 1, 0), q(row.liveWeight, 1, 0), q(row.total, 1, 0)]),
  ], [...componentHeaders, ...areaHeaders, `longitud_alfeizar_${L}`, ...items.map(name => `${name}_${F}`)]);
  const axialVerification = await write('axial-primer-nivel', [
    ['categoria', 'muro', `longitud_${L}`, `espesor_${L}`, `area_axial_${L}2`,
      `carga_muerta_acumulada_${F}`, `carga_viva_acumulada_${F}`, `Pm_${F}`, `sigma_axial_${F}/${L}2`,
      `sigma_admisible_${F}/${L}2`, 'demanda_capacidad', 'estado'],
    ...axial.checks.map(row => [row.category, row.tag, q(row.length), q(row.thickness), q(row.area, 0, 2),
      q(row.dead, 1, 0), q(row.live, 1, 0), q(row.total, 1, 0), q(row.stress, 1, -2),
      row.allowable === undefined ? '' : q(row.allowable, 1, -2), row.utilization ?? '', row.status]),
  ]);
  const axialByLevel=await write('axial-por-nivel',[
    ['nivel','muro',`Pm_${F}`,`sigma_${F}/${L}2`,`limite_${F}/${L}2`,'estado'],
    ...axial.checksByLevel.map(row=>[row.levelId,row.tag,q(row.total,1,0),q(row.stress,1,-2),row.allowable===undefined?'':q(row.allowable,1,-2),row.status])
  ]);
  const wallDensity=await write('densidad-muros',[
    ['direccion',`Ap_${L}2`,`sum_Lt_${L}2`,'densidad_provista','densidad_requerida','estado','observacion'],
    ...axial.density.map(row=>[row.direction,q(row.floorArea,0,2),q(row.providedWallArea,0,2),row.provided,row.required,row.report.status,row.report.message])
  ]);
  return { serviceMetering, axialVerification, axialByLevel, wallDensity };
}
