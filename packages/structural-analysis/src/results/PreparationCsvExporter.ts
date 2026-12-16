import { writeReportTable } from '@app-alba/reporting';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { compactCsvRows, csvFilesEnabled } from '@app-alba/reporting';
import { compareWallTags, type BuildingCenterOfMassResult, type TributaryAnalysisResult } from '@app-alba/analysis-core';
import type { CenterOfRigidityResult } from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import type { SeismicTorsionService } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import type { StaticSeismicLoadService } from '@app-alba/structural-core/seismic/StaticSeismicLoadService';
import { StructuralModelUnits, type StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';
import { aggregateWallWeights, type MeteringSupport } from '@app-alba/structural-core/metering/WallWeightAggregation';
import type { AxialLoadResult } from '@app-alba/structural-core/axial/AxialLoadService';
import { exportAxialCsv } from './AxialCsvExporter.js';
import { MassContributionReport } from './MassContributionReport.js';
import { RigidityCenterDetailReport } from './RigidityCenterDetailReport.js';

/** Report tables use configured F-L units and a common lower-left PLAN origin. */
export async function exportPreparationCsv(options: { id: string; outputDirectory: string; reportUnits: StructuralUnitSelection;
  planOrigin: { x: number; y: number }; supports: readonly MeteringSupport[]; tributary: TributaryAnalysisResult }, mass: BuildingCenterOfMassResult,
  seismic: ReturnType<typeof StaticSeismicLoadService.calculate>, rigidity: CenterOfRigidityResult,
  torsion: ReturnType<typeof SeismicTorsionService.apply> | undefined, translation: { x: number; y: number }, axial?: AxialLoadResult) {
  const { units, F, L, M, q, x, y, parameters, write, metering, meteringDetail, massCenterDetail, massCenters, massContributions } = await exportMeteringTables(options, mass);
  const sx = (value: number) => x(value - translation.x);
  const sy = (value: number) => y(value - translation.y);
  const levelOrder = new Map(mass.levels.map((level, i) => [level.id, i]));
  const unitLoads=rigidity.method==='unit-loads';
  const rigidityDetail = unitLoads
    ? await write('rigidez-condensada',new RigidityCenterDetailReport().stiffnessRows(rigidity,units))
    : await write('rigideces-muros', [
    ['nivel', 'muro', 'direccion', `altura_muro_${L}`, `E_${F}/${L}2`, `G_${F}/${L}2`, `I_${L}4`, `As_${L}2`, `K_${F}/${L}`],
    ...[...rigidity.walls].sort((a, b) => (levelOrder.get(a.levelId)! - levelOrder.get(b.levelId)!) || a.direction.localeCompare(b.direction) || compareWallTags(a.wallId, b.wallId))
      .map(wall => [wall.levelId, wall.wallId, wall.direction.toUpperCase(), q(wall.height), q(wall.e, 1, -2), q(wall.g, 1, -2),
        q(wall.inertia, 0, 4), q(wall.shearArea, 0, 2), q(wall.stiffness, 1, -1)]),
  ]);
  const rigidityCenters = await write('centros-rigidez', [
    ['nivel', unitLoads?`Kxx_${F}/${L}`:`sum_Kx_${F}/${L}`, unitLoads?`Kyy_${F}/${L}`:`sum_Ky_${F}/${L}`,
      ...(unitLoads?[]:[`sum_Kx_y_${F}`,`sum_Ky_x_${F}`]),
      `xcr_${L}`, `ycr_${L}`, `xcm_${L}`, `ycm_${L}`, `ex_${L}`, `ey_${L}`],
    ...rigidity.levels.map(level => [level.levelId, q(level.kx, 1, -1), q(level.ky, 1, -1),
      ...(unitLoads?[]:[q(level.kx, 1, -1) * sy(level.centerOfRigidity.y), q(level.ky, 1, -1) * sx(level.centerOfRigidity.x)]),
      sx(level.centerOfRigidity.x), sy(level.centerOfRigidity.y), sx(level.centerOfMass.x), sy(level.centerOfMass.y), q(level.deltaX), q(level.deltaY)]),
  ]);
  const rigidityCenterDetail=await write('centros-rigidez-detalle',new RigidityCenterDetailReport().rows(rigidity,units,{
    x:options.planOrigin.x+translation.x,y:options.planOrigin.y+translation.y,
  }));
  // A building of one system writes one set; directions of their own systems, one set each, suffixed _x and _y.
  const sets = seismic.directions ? [['_x', seismic.directions.x], ['_y', seismic.directions.y]] as const : [['', seismic]] as const;
  const factors = (set: typeof seismic, suffix: string) => {
    const { input, baseShear, periodSeconds, exponent, distributionDenominator: denominator } = set;
    return [
      ['C', baseShear.effectiveAmplificationFactor],
      ['R_base', set.reduction.baseReductionFactor], ['Ia', set.reduction.irregularityHeightFactor], ['Ip', set.reduction.irregularityPlanFactor],
      ['R', input.reductionFactor], ['coeficiente_sismico', baseShear.coefficient], [`peso_edificio_${F}`, q(mass.totalWeight, 1, 0)],
      [`cortante_basal_${F}`, q(baseShear.baseShearKN, 1, 0)], ['periodo_s', periodSeconds], ['exponente_k', exponent],
      [`sum_peso_hk_${F}_${L}^${exponent}`, q(denominator, 1, exponent)],
    ].map(([key, value]) => [`${key}${suffix}`, value] as const);
  };
  const { input } = seismic;
  parameters.push(...[
    ['Z', input.zoneFactor], ['U', input.useFactor], ['S', input.soilFactor],
    ...sets.flatMap(([suffix, set]) => factors(set, suffix)),
    ['metodo_centro_rigidez',rigidity.method], ['condicion_rigidez', rigidity.endCondition], ['direccion_fuerzas', seismic.directions ? 'Cada dirección con su sistema' : 'Misma magnitud en X e Y'],
    ...(torsion ? [['ratio_accidental', Math.abs(torsion.application.cases.find(item => item.eccentricityRatio !== 0)?.eccentricityRatio ?? 0)]] : []),
  ].map(([key, value]) => ['analisis', key!, value!]));
  const seismicDetail = await write('fuerzas-sismicas-detalle', sets.flatMap(([suffix, set], index) => [
    ...(index ? [[]] : []),
    [`nivel${suffix}`, `peso_${F}`, `altura_${L}`, `peso_hk_${F}_${L}^${set.exponent}`, 'alpha', `fuerza_${F}`],
    ...set.forces.map((force, i) => [String(force.level), q(mass.levels[i]!.result.totalWeight, 1, 0), q(force.height),
      q(set.distributionTerms[i]!, 1, set.exponent), force.alpha, q(force.forceKN, 1, 0)]),
  ]));
  const torsionFile = torsion ? await write('torsion-sismica', [
    ['caso', 'nivel', 'direccion', `Fx_${F}`, `Fy_${F}`, `ancho_perpendicular_${L}`, 'ratio_accidental',
      `e_accidental_${L}`, `Mz_natural_cr_${M}`, `Mz_accidental_${M}`, `Mz_total_cr_${M}`],
    ...torsion.rows.map(row => [row.caseId, row.levelId, row.direction.toUpperCase(), q(row.fx, 1, 0), q(row.fy, 1, 0), q(row.dimension),
      row.ratio, q(row.eccentricity), q(row.naturalMoment, 1, 1), q(row.accidentalMoment, 1, 1), q(row.totalMomentAtCR, 1, 1)]),
  ]) : undefined;
  // The combinations the engineer defined, as written to ETABS and SAP2000.
  const casesFile = torsion?.application.combinations?.length ? await write('casos-sismicos', [
    ['combinacion', 'tipo', 'diseno', 'caso', 'factor'],
    ...torsion.application.combinations.flatMap(item => item.terms.map(term => [item.id, item.type, item.design?.toUpperCase() ?? '', term.caseId, term.factor])),
  ]) : undefined;
  if (csvFilesEnabled() && !casesFile) await rm(join(options.outputDirectory, `${options.id}-casos-sismicos.csv`), { force: true });
  if (csvFilesEnabled() && !torsionFile) await rm(join(options.outputDirectory, `${options.id}-torsion-sismica.csv`), { force: true });
  if (axial) parameters.push(
    ['verificacion_axial', `fm_${F}/${L}2`, axial.checks[0]!.fm > 0 ? q(axial.checks[0]!.fm, 1, -2) : 'Pendiente'],
    ['verificacion_axial', 'nivel_verificado', axial.checks[0]!.levelId],
    ['verificacion_axial', `altura_muro_${L}`, q(axial.checks[0]!.height)],
    ['metrado_servicio', 'carga_viva', '100% entrepisos y 100% sobrecarga propia de azotea'],
    ['metrado_servicio', 'columnas_COLS', 'Excluidas del metrado por configuracion del proyecto'],
    ['metrado_servicio', 'transferencia_vertical', 'Acumulacion por el mismo tag de muro en la planta tipica'],
  );
  const axialFiles = axial ? await exportAxialCsv(axial, options) : {};
  if (!axial && csvFilesEnabled()) for (const name of ['metrado-servicio', 'axial-primer-nivel']) await rm(join(options.outputDirectory, `${options.id}-${name}.csv`), { force: true });
  const analysisParameters = await write('parametros-analisis', parameters);
  return { analysisParameters, metering, meteringDetail, massCenterDetail, massCenters, massContributions, rigidityDetail, rigidityCenters, rigidityCenterDetail, seismicDetail,
    ...axialFiles, ...(torsionFile ? { torsion: torsionFile } : {}), ...(casesFile ? { seismicCases: casesFile } : {}) };
}


type MeteringCsvOptions = Parameters<typeof exportPreparationCsv>[0];

async function exportMeteringTables(options: MeteringCsvOptions, mass: BuildingCenterOfMassResult) {
  const units = new StructuralModelUnits(options.reportUnits);
  const F = units.forceUnit; const L = units.lengthUnit; const M = units.labels.moment;
  const q = (value: number, f = 0, l = 1) => units.fromQuantity(value, f, l);
  const x = (value: number) => q(value - options.planOrigin.x);
  const y = (value: number) => q(value - options.planOrigin.y);
  const parameters: (string | number)[][] = [['informe', 'parametro', 'valor']];
  // Move only selected INPUT columns when constant; never hide equal-but-distinct level results.
  const write = (name: string, rows: (string | number)[][], constantInputs: readonly string[] = [], zeroOnly: readonly string[] = []) => {
    const removed = new Set<number>();
    rows[0]!.forEach((header, index) => {
      const values = rows.slice(1).map(row => row[index]!).filter(value => value !== '');
      if (!values.length) { removed.add(index); return; }
      if (zeroOnly.includes(String(header)) && values.every(value => value === 0)) { removed.add(index); return; }
      if (constantInputs.includes(String(header)) && values.every(value => value === values[0])) {
        parameters.push([name, header, values[0]!]); removed.add(index);
      }
    });
    return writeReportTable(compactCsvRows(rows.map(row => row.filter((_, index) => !removed.has(index)))), {
      outputDirectory: options.outputDirectory, fileName: `${options.id}-${name}.csv`,
    });
  };
  const weights = aggregateWallWeights(mass, options.tributary, options.supports);
  const itemNames = [...new Set(mass.levels.flatMap(level => level.result.contributions.filter(c => c.kind === 'area-load' || c.kind === 'stair').map(c => c.itemName!)))];
  const weightHeader = [`peso_muro_${F}`, `peso_tarrajeo_${F}`, `peso_solera_${F}`, `peso_dintel_${F}`, `peso_losa_${F}`, `peso_cv_sismico_${F}`, `peso_alfeizar_${F}`,
    ...itemNames.map(name => `${name}_${F}`), `peso_total_${F}`];
  const weightValues = (row: typeof weights[number]) => [row.wallWeight, row.plasterWeight, row.soleraWeight, row.lintelWeight, row.slabWeight, row.liveWeight, row.sillWeight,
    ...itemNames.map(name => row.additional.get(name) ?? 0), row.total].map(value => q(value, 1, 0));
  const baseHeader = ['nivel', 'categoria', 'muro', `longitud_${L}`, `espesor_${L}`, `area_tributaria_${L}2`];
  if (new Set([...baseHeader, ...weightHeader]).size !== baseHeader.length + weightHeader.length) throw new Error('El nombre de una partida duplica una columna del metrado; cambia su nombre.');
  const baseValues = (row: typeof weights[number]) => [row.levelId, row.category, row.tag, q(row.length), q(row.thickness), q(row.tributaryArea, 0, 2)];
  const assignedAreaHeader = [`area_solera_${L}2`, `area_dintel_${L}2`, `area_alfeizar_${L}2`];
  const metering = await write('metrado', [
    [...baseHeader, `altura_tributaria_${L}`, `area_muro_${L}2`, `longitud_dintel_${L}`, `longitud_alfeizar_${L}`, ...assignedAreaHeader,
      `gamma_muro_${F}/${L}3`, `gamma_tarrajeo_${F}/${L}3`, `gamma_concreto_${F}/${L}3`,
      `q_losa_${F}/${L}2`, `q_cv_${F}/${L}2`, 'factor_cv', ...weightHeader],
    ...weights.map(row => [...baseValues(row), q(row.height), q(row.planArea, 0, 2), q(row.lintelLength), q(row.sillLength),
      q(row.soleraArea, 0, 2), q(row.lintelArea, 0, 2), q(row.sillArea, 0, 2),
      row.wallVolume > 0 ? q(row.wallSpecificWeight, 1, -3) : '', row.plasterVolume > 0 ? q(row.plasterSpecificWeight, 1, -3) : '',
      row.soleraVolume + row.lintelVolume + row.slabVolume > 0 ? q(row.concreteSpecificWeight, 1, -3) : '',
      row.tributaryArea > 0 ? q(row.slabLoadPerArea, 1, -2) : '', row.tributaryArea > 0 ? q(row.liveLoadPerArea, 1, -2) : '', row.liveLoadFactor, ...weightValues(row)]),
  ], [`gamma_muro_${F}/${L}3`, `gamma_tarrajeo_${F}/${L}3`, `gamma_concreto_${F}/${L}3`,
    `q_cv_${F}/${L}2`, 'factor_cv', `q_losa_${F}/${L}2`], [...weightHeader.slice(0, 7), ...assignedAreaHeader, `longitud_alfeizar_${L}`]);
  // Both public paths refer to one complete table, avoiding two copies of every wall row.
  const meteringDetail = metering;
  if (csvFilesEnabled()) for (const retired of ['partidas-por-area', 'metrado-detalle', 'fuerzas-sismicas']) {
    await rm(join(options.outputDirectory, `${options.id}-${retired}.csv`), { force: true });
  }
  const massCenterDetail = await write('centros-masa-detalle', [
    ['nivel', 'categoria', 'muro', `peso_${F}`, `xcm_${L}`, `ycm_${L}`, `peso_x_${M}`, `peso_y_${M}`],
    ...weights.filter(row => row.total > 0).map(row => {
      const mx = row.momentX - row.total * options.planOrigin.x;
      const my = row.momentY - row.total * options.planOrigin.y;
      return [row.levelId, row.category, row.tag, q(row.total, 1, 0), q(mx / row.total), q(my / row.total), q(mx, 1, 1), q(my, 1, 1)];
    }),
  ]);
  const massCenters = await write('centros-masa', [
    ['nivel', `sum_peso_${F}`, `sum_peso_x_${M}`, `sum_peso_y_${M}`, `xcm_${L}`, `ycm_${L}`],
    ...mass.levels.map(level => {
      const mx = level.result.contributions.reduce((sum, item) => sum + item.weight * (item.centroid.x - options.planOrigin.x), 0);
      const my = level.result.contributions.reduce((sum, item) => sum + item.weight * (item.centroid.y - options.planOrigin.y), 0);
      return [level.id, q(level.result.totalWeight, 1, 0), q(mx, 1, 1), q(my, 1, 1), q(mx / level.result.totalWeight), q(my / level.result.totalWeight)];
    }),
  ]);
  const massContributions=await write('centros-masa-aportes',new MassContributionReport().rows(mass,options.supports,options.planOrigin,units));
  return { units, F, L, M, q, x, y, parameters, write, metering, meteringDetail, massCenterDetail, massCenters, massContributions };
}

/** The same metering tables without calculating seismic forces or building a structural model. */
export async function exportMeteringCsv(options: MeteringCsvOptions, mass: BuildingCenterOfMassResult, axial?: AxialLoadResult) {
  const { parameters, write, metering, meteringDetail, massCenterDetail, massCenters, massContributions } = await exportMeteringTables(options, mass);
  const axialFiles = axial ? await exportAxialCsv(axial, options) : {};
  parameters.push(['metrado', 'carga_viva_servicio', '100%'], ['metrado', 'peso_columnas', 'Excluido']);
  const analysisParameters = await write('parametros-analisis', parameters);
  return { metering, meteringDetail, massCenterDetail, massCenters, massContributions, analysisParameters, ...axialFiles };
}
