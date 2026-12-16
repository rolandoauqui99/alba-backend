import {mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {writeReportTable,csvFilesEnabled} from '@app-alba/reporting';
import {StructuralModelUnits} from '@app-alba/structural-core/units/StructuralModelUnits';
import {StructuralResultUnits} from '@app-alba/structural-core/results/StructuralResultUnits';
import {wallActionsRows,wallActionsDetailRows,wallActionsEnvelopeRows} from '../results/WallActionsCsv.js';
import {clearEtabsReports,exportEtabsResultsCsv} from '../results/EtabsResultsCsvExporter.js';
import {CsiWallForcesReport} from '../results/CsiWallForcesReport.js';
import {StructuralEngineComparator} from '@app-alba/structural-core/comparison/StructuralEngineComparator';
import {compareCsiEngines} from '@app-alba/structural-core/comparison/CsiEngineComparison';
import type {SpatialStructuralAnalysisStrategy} from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';
import type {SpatialStaticAnalysisResult,SpatialStructuralModel} from '@app-alba/structural-core/domain/types';
import type {ModalSpectralResult} from '@app-alba/structural-core/domain/ModalSpectral';
import type {EtabsSeismicApplication} from '@app-alba/structural-core/seismic/SeismicTorsionService';
import type {ProjectAnalysisOptions} from './ProjectAnalysisOptions.js';

export interface EngineAnalysisInput {
  model:SpatialStructuralModel;
  audit:{config:ProjectAnalysisOptions;warnings:readonly string[]};
  etabsOptions:{seismicApplication?:EtabsSeismicApplication};
  levels:readonly {id:string}[];
  files:Readonly<Record<string,string>>;
}

/** Validated engine results in the internal kN–m model, before any report exists. */
export interface EngineSolution {
  raw:readonly SpatialStaticAnalysisResult[];
  internal:{openSees:SpatialStaticAnalysisResult|null;etabs:SpatialStaticAnalysisResult|null;sap2000:SpatialStaticAnalysisResult|null;simplified:SpatialStaticAnalysisResult|null};
  pairComparisons:readonly ReturnType<typeof compareCsiEngines>[];
  warnings:readonly string[];
}

/** The cases an engine solved: the static ones, and the response spectrum ones where it ran the modal analysis. */
const solvedCases = (analysis: SpatialStaticAnalysisResult) => [...analysis.cases, ...(analysis.modal?.cases ?? [])];
const solvedCaseIds = (model: EngineAnalysisInput['model'], analysis: SpatialStaticAnalysisResult) =>
  [...model.loadCaseIds, ...(analysis.modal && model.modalSpectral ? model.modalSpectral.cases.map(item => item.id) : [])];
/** Engines are compared on the same static cases only; a modal analysis has no counterpart to compare with. */
const comparablePairs = (analyses: readonly SpatialStaticAnalysisResult[]) => {
  const plain = analyses.filter(analysis => !analysis.modal);
  return plain.flatMap((first, i) => plain.slice(i + 1).map(second => [first, second] as const));
};

/** Executes configured engines and publishes validated analysis results; no CAD or geometry preparation. */
export class ProjectEngineAnalysisService {
 /** Solve and publish, as one step; a failed rerun leaves no previous tables looking current. */
 async analyze(prepared:EngineAnalysisInput,strategies:readonly SpatialStructuralAnalysisStrategy[]) {
    this.validate(prepared,strategies);
    await this.clearReports(prepared,strategies.map(strategy=>strategy.engine));
    return this.exportResults(prepared,await this.solve(prepared,strategies));
 }

 /** Runs the engines and checks their results. Writes no report; only a CSI model path is prepared. */
 async solve(prepared:EngineAnalysisInput,strategies:readonly SpatialStructuralAnalysisStrategy[]):Promise<EngineSolution> {
    this.validate(prepared,strategies);
    if (strategies.some(strategy => strategy.engine !== 'opensees' && strategy.engine !== 'simplified')) {
      // A CSI engine saves its model file there.
      if (!prepared.audit.config.outputDirectory.trim()) throw new Error('Selecciona la carpeta de resultados del proyecto.');
      await mkdir(prepared.audit.config.outputDirectory, { recursive: true });
    }
    if (!prepared.model.loadCaseIds.length && !prepared.model.modalSpectral) throw new Error('Elige al menos un caso para ejecutar.');
    const raw = await Promise.all(strategies.map(strategy => strategy.analyze(prepared.model)));
    const invalid = raw.flatMap(analysis => solvedCaseIds(prepared.model, analysis).flatMap(caseId => {
      const loadCase = solvedCases(analysis).find(item => item.caseId === caseId);
      const expected = new Set([...prepared.model.wallPiers, ...prepared.model.shells?.cuts ?? []].map(wall => `${wall.wallId}\0${wall.levelId}`));
      const actual = loadCase?.wallActions.map(action => `${action.wallId}\0${action.levelId}`) ?? [];
      const valid = loadCase?.converged && Number.isFinite(loadCase.equilibriumError) && loadCase.equilibriumError <= 1e-3
        && actual.length === expected.size && new Set(actual).size === expected.size && actual.every(key => expected.has(key))
        && loadCase.wallActions.every(action => action.station === 'bottom' && [action.shear, action.moment, action.axial].every(Number.isFinite));
      if (valid) return [];
      const reasons: string[] = [];
      if (!loadCase) reasons.push('sin resultados del caso');
      else {
        if (!loadCase.converged) reasons.push('el motor no confirma convergencia/validacion interna');
        if (!Number.isFinite(loadCase.equilibriumError) || loadCase.equilibriumError > 1e-3 || !loadCase.converged) {
          reasons.push(`error relativo de equilibrio=${loadCase.equilibriumError}; aplicado (kN, kN, kN.m)=${JSON.stringify(loadCase.appliedResultant)}; reaccion equilibrante=${JSON.stringify(loadCase.baseReaction)}`);
        }
        const missing = [...expected].filter(key => !actual.includes(key));
        const unexpected = actual.filter(key => !expected.has(key));
        if (missing.length) reasons.push(`muros/niveles faltantes: ${missing.map(key => key.replace('\0', '/')).join(', ')}`);
        if (unexpected.length) reasons.push(`muros/niveles inesperados: ${unexpected.map(key => key.replace('\0', '/')).join(', ')}`);
        if (new Set(actual).size !== actual.length) reasons.push('resultados de muro/nivel duplicados');
        if (loadCase.wallActions.some(action => action.station !== 'bottom' || ![action.shear, action.moment, action.axial].every(Number.isFinite))) reasons.push('acciones no finitas o estacion distinta de la base del muro');
      }
      return [`${analysis.engine}/${caseId}: ${reasons.join('; ')}`];
    }));
    if (invalid.length) throw new Error(`Analysis failed convergence, equilibrium or wall-result coverage. No se publicaron las fuerzas de muros.\n${invalid.join('\n')}`);
    const find = (engine: SpatialStaticAnalysisResult['engine']) => raw.find(result => result.engine === engine) ?? null;
    const pairComparisons = comparablePairs(raw).map(([first, second]) => compareCsiEngines(first, second));
    return { raw, internal: { openSees: find('opensees'), etabs: find('etabs'), sap2000: find('sap2000'), simplified: find('simplified') }, pairComparisons,
      warnings: [...prepared.audit.warnings, ...pairComparisons.filter(pair => !pair.allWithinTolerance).map(pair => `Diferencias superiores al 5% entre ${pair.engineA} y ${pair.engineB}.`)] };
 }

 private validate(prepared:EngineAnalysisInput,strategies:readonly SpatialStructuralAnalysisStrategy[]):void {
    if (!strategies.length || new Set(strategies.map(strategy => strategy.engine)).size !== strategies.length) {
      throw new Error('Configure at least one engine, without duplicates.');
    }
    const { config } = prepared.audit;
    if (strategies.some(strategy => strategy.engine === 'sap2000')) {
      if (!config.sap2000?.reportsDirectory.trim()) throw new Error('Configure sap2000.reportsDirectory.');
      if (config.sap2000.reportsDirectory.replaceAll('\\', '/').toLowerCase().replace(/\/$/, '') === config.etabsReportsDirectory.replaceAll('\\', '/').toLowerCase().replace(/\/$/, '')) throw new Error('ETABS and SAP2000 reports require different directories.');
    }
 }

 private async clearReports(prepared:EngineAnalysisInput,engines:readonly string[]):Promise<void> {
    const { config } = prepared.audit;
    if (engines.includes('sap2000') && config.sap2000) await clearEtabsReports(config.sap2000.reportsDirectory);
    const fileNames = [`${config.id}-modos.csv`, `${config.id}-modal-cortante.csv`, `${config.id}-modal-muros.csv`, `${config.id}-cortantes-momentos.csv`, `${config.id}-acciones-detalle.csv`, `${config.id}-envolvente-muros.csv`, `${config.id}-comparacion-motores.csv`];
    if (csvFilesEnabled()) await Promise.all(fileNames.map(name => rm(join(config.outputDirectory, name), { force: true })));
    await clearEtabsReports(config.etabsReportsDirectory);
 }

 private async exportModal(modal:ModalSpectralResult,prepared:EngineAnalysisInput,units:StructuralModelUnits):Promise<Record<string,string>> {
    const {config}=prepared.audit,force=units.labels.force,moment=units.labels.moment;
    const write=(name:string,rows:Parameters<typeof writeReportTable>[0])=>writeReportTable(rows,{outputDirectory:config.outputDirectory,fileName:`${config.id}-${name}.csv`});
    const modes=await write('modos',[['modo','periodo_s','frecuencia_hz','masa_x','masa_y','masa_rz','acumulada_x','acumulada_y','acumulada_rz'],
      ...modal.modes.map(row=>[row.mode,row.period,row.frequency,row.massRatioX,row.massRatioY,row.massRatioRz,row.cumulativeX,row.cumulativeY,row.cumulativeRz])]);
    const shear=await write('modal-cortante',[['caso','nivel',`fuerza_${force}`,`cortante_${force}`,'factor_escala','muro_critico','deriva_elastica','deriva_inelastica','limite','estado'],
      ...modal.directions.flatMap(item=>item.stories.map(story=>[item.caseId,story.levelId,units.fromForce(story.forceKN),units.fromForce(story.storyShearKN),item.scaleFactor,story.governingWallId,story.elasticDrift,story.inelasticDrift,story.driftLimit,story.driftStatus]))]);
    const walls=await write('modal-muros',[['caso','nivel','muro','direccion',`cortante_${force}`,`momento_${moment}`,`axial_${force}`],
      ...modal.cases.flatMap(item=>item.wallActions.map(action=>[item.caseId,action.levelId,action.wallId,action.direction,units.fromForce(action.shear),units.fromMoment(action.moment),units.fromForce(action.axial)]))]);
    return {...(modes?{modalModes:modes}:{}),...(shear?{modalShear:shear}:{}),...(walls?{modalWalls:walls}:{})};
 }

 /** Publishes an already solved analysis in the configured report units; never runs an engine. */
 async exportResults(prepared:EngineAnalysisInput,solution:EngineSolution) {
    const { config } = prepared.audit;
    await this.clearReports(prepared,solution.raw.map(analysis=>analysis.engine));
    const units = new StructuralModelUnits(config.reportUnits);
    const display = new StructuralResultUnits(units);
    const { openSees, etabs, sap2000 } = solution.internal;
    const comparison = openSees && etabs && !openSees.modal ? new StructuralEngineComparator().compare(openSees, etabs) : null;
    const displayed = solution.raw.map(analysis => display.analysis(analysis)!);
    const pairComparisons = comparablePairs(displayed).map(([first, second]) => compareCsiEngines(first, second));
    const result = { units: units.labels, internal: solution.internal, openSees: display.analysis(openSees), etabs: display.analysis(etabs), sap2000: display.analysis(sap2000), comparison: display.comparison(comparison), pairComparisons };
    const legacyResults={...result,etabs:null,sap2000:null};
    const legacyAnalyses=[result.openSees].filter(item=>item!==null);
    const actionsPath = legacyAnalyses.length ? await writeReportTable(wallActionsRows(legacyResults, prepared.levels.map(level => level.id), units.labels, config.seismic.caseNames), {
      outputDirectory: config.outputDirectory, fileName: `${config.id}-cortantes-momentos.csv`,
    }) : undefined;
    const detailPath = legacyAnalyses.length ? await writeReportTable(wallActionsDetailRows(legacyAnalyses, units.labels), {
      outputDirectory: config.outputDirectory, fileName: `${config.id}-acciones-detalle.csv`,
    }) : undefined;
    const envelopePath = legacyAnalyses.length ? await writeReportTable(wallActionsEnvelopeRows(legacyAnalyses, units.labels), {
      outputDirectory: config.outputDirectory, fileName: `${config.id}-envolvente-muros.csv`,
    }) : undefined;
    const etabsReports = result.etabs?.cases.some(c => c.details)
      ? await exportEtabsResultsCsv(result.etabs, { outputDirectory: config.etabsReportsDirectory, id: config.id, labels: units.labels }) : {};
    if(result.etabs)for(const table of new CsiWallForcesReport().tables(result.etabs,units.labels)){
      etabsReports[table.file]=await writeReportTable(table.rows, {outputDirectory:config.etabsReportsDirectory,fileName:table.file});
    }
    const sap2000Reports = result.sap2000?.cases.some(c => c.details) && config.sap2000
      ? await exportEtabsResultsCsv(result.sap2000, { outputDirectory: config.sap2000.reportsDirectory, id: config.id, labels: units.labels }) : {};
    if(result.sap2000&&config.sap2000)for(const table of new CsiWallForcesReport().tables(result.sap2000,units.labels)){
      sap2000Reports[table.file]=await writeReportTable(table.rows, {outputDirectory:config.sap2000.reportsDirectory,fileName:table.file});
    }
    const modalFiles = openSees?.modal ? await this.exportModal(openSees.modal,prepared,units) : {};
    const engineComparison = pairComparisons.length ? await writeReportTable([
      ['motor_a', 'motor_b', 'caso', 'nivel', 'muro', 'direccion', 'magnitud', 'unidad', 'valor_a', 'valor_b', 'diferencia_absoluta', 'diferencia_relativa', 'dentro_tolerancia'],
      ...pairComparisons.flatMap(pair => pair.rows.map(row => [pair.engineA, pair.engineB, row.caseId, row.levelId, row.wallId, row.direction,
        row.quantity, row.quantity === 'moment' ? units.labels.moment : units.labels.force, row.valueA, row.valueB, row.absoluteDifference, row.relativeDifference, row.withinTolerance ? 'Si' : 'No'])),
    ], { outputDirectory: config.outputDirectory, fileName: `${config.id}-comparacion-motores.csv` }) : undefined;
    return { files: { ...prepared.files, ...modalFiles, ...(actionsPath?{wallActions:actionsPath}:{}), ...(detailPath?{detail:detailPath}:{}), ...(envelopePath?{envelope:envelopePath}:{}), etabsReports, sap2000Reports,
      ...(engineComparison ? { engineComparison } : {}) }, result, warnings: solution.warnings };
  }
}
