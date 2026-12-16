import {transverseLengthFormulaAdapter} from '../adapters/TransverseLengthFormula.js';
import { e030Edition, type StructuralSystem } from '@app-alba/peru-rne';
import { specificWeightByObject, type SillHeights } from '@app-alba/analysis-core';
import {withDiaphragmMasses} from '@app-alba/structural-core/seismic/DiaphragmMass';
import type {SpatialStructuralModel} from '@app-alba/structural-core/domain/types';
import {buildingMassProperties,type BuildingCenterOfMassResult} from '@app-alba/analysis-core';
import type {BuildingLoadPreparation} from '@app-alba/structural-core/axial/BuildingLoadPreparation';
import { NumberFormatter, type NumberFormatSettings } from '@app-alba/engineering-units';
import {buildingLevelDimensions} from '@app-alba/analysis-core/analysis/mass/BuildingLevelDimensions';
import {slabRegimeResolver,slabTributaryResolver} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import {withSpatialModelLoads,withSpatialModelActions} from '@app-alba/structural-core/assembly/SpatialModelLoads';
import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';
import { Layer, type LayerReference } from '@app-alba/layers';
import { ProjectEngineAnalysisService, type EngineSolution } from './ProjectEngineAnalysisService.js';
import { resolveProjectModeling } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';
import { exportProjectWorkbook, validateProjectReports } from '@app-alba/report-excel/results/ProjectWorkbookExporter';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type CadDrawing } from '@app-alba/autocad-client';
import { TributaryAreaDrawer, TributaryPlanDrawer, type TributaryPlanOptions } from '@app-alba/autocad-client/analysis';
import { ByLayer } from '@app-alba/analysis-core';
import { exportWallSectionsCsv, exportTributaryAreasCsv } from '@app-alba/autocad-client/reports';
import { BuildingCenterOfMassService, FloorMassGeometrySource, TributaryAreaService, wallOwnedFloorGeometry, minWidth, maxWidth, toRing, planOutlineArea, type BuildingCenterOfMassOptions } from '@app-alba/analysis-core';
import { ReportSession, type ReportRows } from '@app-alba/reporting';
import { AxialLoadService, addRoofPermanentLoads, parapetContributions, axialWallLengths } from '@app-alba/structural-core/axial/AxialLoadService';
import { ScaledGeometrySelector } from '../sources/ScaledGeometrySelector.js';
import { DistinctGeometrySelector } from '../sources/DistinctGeometrySelector.js';
import { PlanGeometrySelector } from '../sources/PlanGeometrySelector.js';
import { AutoCadSpatialModelSource, type AutoCadStructuralSources } from '../sources/AutoCadSpatialModelSource.js';
import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import { rememberTorsionConstants, unsolvedTorsionContours } from '@app-alba/structural-core/geometry/SectionTorsion';
import type { Point2 } from '@app-alba/structural-core/domain/types';
import { placeSpatialModel } from '@app-alba/structural-core/geometry/SpatialModelPlacement';
import { StaticSeismicLoadService } from '@app-alba/structural-core/seismic/StaticSeismicLoadService';
import { CenterOfRigidityService } from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import { SeismicTorsionService } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import { exportPreparationCsv, exportMeteringCsv } from '../results/PreparationCsvExporter.js';
import { StructuralModelUnits } from '@app-alba/structural-core/units/StructuralModelUnits';
import type { SpatialStructuralAnalysisStrategy } from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';
import type { ProjectAnalysisOptions,ProjectModelOptions } from './ProjectAnalysisOptions.js';
import { etabsStrategyOptions } from './EtabsProjectConfiguration.js';
import type { SpatialLevelInput, SpatialLoadCaseInput } from '@app-alba/structural-core/domain/types';
import { withWallSectionPolicy } from '@app-alba/structural-core/geometry/WallSectionPolicy';
import { assembleProjectModel, assembleShellModel } from './ProjectModelAssembly.js';
import { WallTransformationProjectReport } from '../reports/wall-transformation/WallTransformationProjectReport.js';
import { ProjectSectionDrawingService } from '../drawings/ProjectSectionDrawingService.js';

/** One plan snapshot and one set of calculated sections/cells for drawing, metering and analysis. */
export class ProjectAnalysisWorkflow {
  /** Selected CAD reports only; never creates a CSI model or seismic cases. */
  static async prepareReports(query: CadGeometry, drawing: CadDrawing, options: ProjectAnalysisOptions,
    selection = { sections: true, tributary: true, metering: true }, onProgress: (message: string) => void = () => {}) {
    if (!Object.values(selection).some(Boolean)) throw new Error('Selecciona secciones, areas tributarias o metrado.');
    if (options.documents?.wallTransformation?.enabled && !selection.sections) throw new Error('El informe Word requiere activar Secciones.');
    validateProjectReports(options.reports);
    if (!options.intermediateDirectory.trim()) throw new Error('Configura intermediateDirectory.');
    const writeCsv = options.reports?.format !== 'xlsx';
    const captured = await ReportSession.capture(writeCsv, async () => {
      const g = options.geometry, warnings: string[] = [];
      const sources = projectSources(g, warnings, selection.tributary || selection.metering);
      await Promise.all(Object.values(sources).map(source => source.resolve(query)));
      const walls = [...await sources.wallsX.resolve(query), ...await sources.wallsY.resolve(query)];
      if (!walls.length) throw new Error('No se encontraron muros en la seleccion.');
      const points = [...walls, ...await sources.columns.resolve(query)].flatMap(item => item.points);
      const planOrigin = { x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)) };
      const files: Record<string, string> = {};
      if (selection.sections) {
        onProgress('Fusionando secciones X/Y; sin ensamblar dinteles ni ejecutar motores');
        const sectionSources = { wallsX: sources.wallsX, wallsY: sources.wallsY, columns: sources.columns };
        const source = await AutoCadSpatialModelSource.loadForModeling(query, {
          ...projectModelOptions(options, sectionSources),
          stories: buildingLevelDimensions(g.levels,g.slab.thickness,g.baseElevation).map(level=>({id:level.id,height:level.storyHeight})),
        });
        warnings.push(...source.warnings);
        const sectionReport = await exportProjectSections(query, options, source, planOrigin);
        files.sections = sectionReport.filePath;
        if (sectionReport.wordFilePath) files.transformationWord = sectionReport.wordFilePath;
        if (options.drawings.sections.enabled) {
          await new ProjectSectionDrawingService().draw(drawing, options, source);
        }
      }
      if (selection.tributary || selection.metering) {
        onProgress('Calculando areas tributarias');
        let tributary = await TributaryAreaService.analyze(query, { sources,
          slabBehavior:slabTributaryResolver(g.slab,g.slab.thickness,g.slabAssignments),
          contactTolerance: g.contactTolerance, closureTolerance: g.closureTolerance });
        if (!tributary.slabs.length) throw new Error('No se encontraron losas en la seleccion.');
        if (selection.metering) {
          if (tributary.slabs.some(slab => Math.abs(slab.unassignedArea) > Math.max(1e-6, slab.slabArea * 1e-6))) throw new Error('Las areas tributarias no cubren las losas; revisa sus apoyos.');
          onProgress('Calculando metrado y centros de masa; sin fuerzas sismicas ni motores');
          const raw = await FloorMassGeometrySource.load(query, sources, g.closureTolerance);
          const owned = wallOwnedFloorGeometry(raw, tributary, g.contactTolerance);
          tributary = owned.tributary;
          const loaded = owned.loaded, massOptions = projectMassOptions(options, sources);
          const roofLoads = parapetContributions(options.metering.roof.parapets ?? [], loaded, options.materials.specificWeights);
          const mass = addRoofPermanentLoads(await BuildingCenterOfMassService.calculate(query, projectSeismicMassOptions(options, massOptions), { loaded, tributary }), roofLoads);
          const supports = projectMeteringSupports(loaded);
          const axial = options.metering.axial?.enabled ? await AxialLoadService.calculate(query, { loaded, tributary }, massOptions,
            supports, { ...options.metering.axial, roofLiveLoadPerArea:options.metering.axial.roofLiveLoadPerArea ?? options.metering.roof.liveLoadPerArea }, roofLoads, axialWallLengths(loaded, await sources.columns.resolve(query), g.contactTolerance)) : undefined;
          Object.assign(files, await exportMeteringCsv({ id: options.id, outputDirectory: options.intermediateDirectory,
            reportUnits: options.reportUnits, planOrigin, tributary, supports }, mass, axial));
          warnings.push(...mass.warnings);
          if (axial?.checks.some(row => row.status === 'DEFINIR fm')) warnings.push('Verificacion axial pendiente: define fm.');
        }
        warnings.push(...tributary.warnings);
        if (selection.tributary) {
          const units = new StructuralModelUnits(options.reportUnits);
          files.tributary = (await exportTributaryAreasCsv(tributary, { outputDirectory: options.intermediateDirectory,
            fileName: `${options.id}-areas-tributarias.csv`, analysisId: options.id, lengthUnit: units.lengthUnit, lengthScale: units.fromLength(1) })).filePath;
          if (options.drawings.tributary.enabled) await TributaryAreaDrawer.draw(drawing, tributary, options.drawings.tributary.options, projectPlanQuery(query, g, options.drawings.tributary.options.plan), areaWriter(options.numberFormat));
        }
      }
      return { files, warnings };
    });
    const files = writeCsv ? captured.value.files : {} as Record<string, string>;
    if (captured.value.files.transformationWord) files.transformationWord = captured.value.files.transformationWord;
    if (options.reports && options.reports.format !== 'csv') files.workbook = await exportProjectWorkbook({
      filePath: options.reports.excelFilePath!, id: options.id, reports: captured.reports, ...workbookCellFormat(options.numberFormat),
      summary: [['indicador', 'valor'], ['Proyecto', options.id], ['Modo', 'Preparacion sin motores'],
        ['Secciones', selection.sections ? 'Si' : 'No'], ['Areas tributarias', selection.tributary ? 'Si' : 'No'], ['Metrado', selection.metering ? 'Si' : 'No']] });
    return { files, warnings: captured.value.warnings };
  }

  /** Geometry-only preparation: no slab detection, metering, seismic loads or analysis reports. */
  static async prepareModel(query: CadGeometry, drawing: CadDrawing, options: ProjectModelOptions,
    onProgress: (message: string) => void = () => {}) {
    if (!options.outputDirectory.trim()) throw new Error('Configure outputDirectory before exporting model documents.');
    const computed = await this.computeModel(query, options, onProgress);
    await mkdir(options.outputDirectory, { recursive: true });
    if (options.drawings.sections.enabled) {
      await new ProjectSectionDrawingService().draw(drawing, options, computed.source);
    }
    const wordFilePath = await new WallTransformationProjectReport().export(query, options, computed.source);
    return { ...computed, files: { ...(wordFilePath ? { transformationWord: wordFilePath } : {}) } as Record<string, string> };
  }

  /**
   * Assembles the model only: writes no file and draws nothing. The Saint-Venant constants of the wall sections, when
   * asked of the sections, may be solved by whoever runs it, all at once and elsewhere; what it leaves is solved here.
   */
  static async computeModel(query: CadGeometry, options: ProjectModelOptions, onProgress: (message: string) => void = () => {}, torsion?: TorsionSolver) {
    if (!options.id.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(options.id)) throw new Error('Configure a valid project id.');
    if (!options.geometry.levels.length) throw new Error('Configure levels.');
    const g = options.geometry;
    const warnings: string[] = [];
    const sources = projectSources(g, warnings, false);
    await Promise.all(Object.values(sources).map(source => source.resolve(query)));
    // Walls or frames: a building of frames alone has no wall.
    const walls = [...await sources.wallsX.resolve(query), ...await sources.wallsY.resolve(query), ...await sources.frameColumns?.resolve(query) ?? []];
    if (!walls.length) throw new Error(`No se seleccionaron muros en las capas ${Layer.name(g.layers.wallsX)}/${Layer.name(g.layers.wallsY)}. Revisa geometry.planBounds y las capas.`);
    const [wallsX, wallsY, lintels, columns] = await Promise.all([sources.wallsX, sources.wallsY, sources.lintels, sources.columns].map(source => source.resolve(query)));
    onProgress(`Geometría leída: ${wallsX!.length} muros en X, ${wallsY!.length} en Y, ${lintels!.length} dinteles y ${columns!.length} columnas.`);
    onProgress('Calculando secciones transformadas y conectando dinteles con sus muros.');
    const source = await AutoCadSpatialModelSource.loadForModeling(query, {
      ...await modelSourceOptions(query, options, sources),
      // Documents are chosen after solving, so the procedure trace is always kept.
      captureTransformationTrace: true,
      stories: buildingLevelDimensions(g.levels,g.slab.thickness,g.baseElevation).map(level=>({id:level.id,height:level.storyHeight})),
    });
    onProgress(`Secciones transformadas listas: ${source.input.walls.length} muros.`);
    const levels = source.input.levels.map((level, i) => ({ ...level, wallHeight: g.levels[i]!.wallHeight }));
    const modeling = resolveProjectModeling(options), shells = modeling.wallRepresentation === 'shell';
    onProgress(shells ? `Ensamblando los muros como shells en ${levels.length} niveles.` : `Ensamblando modelo de columna ancha en ${levels.length} niveles.`);
    const assembled = shells ? assembleShellModel({ ...source.input, levels }, source.columns, modeling) : await (async () => {
      const wallSections = modeling.wallSections, bare = new SpatialWideColumnModelAssembler().assemble({ ...source.input, levels });
      if (torsion && wallSections?.additional?.torsion === 'section') {
        const pending = unsolvedTorsionContours(bare.wallPiers.flatMap((pier) => pier.section.contour ? [pier.section.contour] : []));
        if (pending.length) { onProgress(`Calculando la constante torsional de ${pending.length} secciones.`); rememberTorsionConstants(pending, await torsion(pending)); }
      }
      return withWallSectionPolicy(bare, wallSections);
    })();
    const placed = placeSpatialModel(assembled, g.placement);
    onProgress(placed.model.shells
      ? `Modelo listo: ${placed.model.nodes.length} nodos, ${placed.model.shells.panels.length} paneles de muro, ${placed.model.frames?.length ?? 0} tramos de columna y ${placed.model.lintels.length} tramos de dintel. Sin metrado ni cargas sísmicas.`
      : `Modelo listo: ${placed.model.nodes.length} nodos, ${placed.model.wallPiers.length} tramos de muro, ${placed.model.lintels.length} tramos de dintel y ${placed.model.rigidArms.length} brazos rígidos. Sin metrado ni cargas sísmicas.`);
    const grid = options.etabs.grid;
    const etabsOptions = { ...etabsStrategyOptions(options.etabs,resolveProjectModeling(options)), savePath: etabsModelPath(options),
      ...(grid ? { grid: { ...grid,
        ...(grid.x ? { x: grid.x.map(x => x + placed.translation.x) } : {}),
        ...(grid.y ? { y: grid.y.map(y => y + placed.translation.y) } : {}),
      } } : {}),
    };
    return { model: placed.model, source, placement:{sourceOrigin:placed.sourceOrigin,origin:placed.origin,translation:placed.translation}, etabsOptions, levels,
      audit: { warnings: [...warnings, ...source.warnings], coverage: source.coverage } };
  }

  static async prepare(query: CadGeometry, drawing: CadDrawing|undefined, options: ProjectAnalysisOptions, onProgress: (message: string) => void = () => {}, preparedModel?: ComputedProjectModel) {
    validateProjectReports(options.reports);
    const writeCsv = options.reports?.format !== 'xlsx';
    const computed = await this.computeLoads(query, options, onProgress, preparedModel);
    const captured = await ReportSession.capture(writeCsv, () => this.exportPreparation(query, drawing, computed, onProgress));
    const workbook = options.reports && options.reports.format !== 'csv'
      ? await this.writeWorkbook(computed, captured.reports) : undefined;
    const files: Record<string, string> = writeCsv ? { ...captured.value } : {};
    if (captured.value.transformationWord) files.transformationWord = captured.value.transformationWord;
    if (workbook) files.workbook = workbook;
    return { ...computed, files, reportTables: captured.reports };
  }

  /** Runs the engines on a computed model: no report, workbook or drawing is touched. */
  static solve(computed: ProjectComputation, strategies: readonly SpatialStructuralAnalysisStrategy[]) {
    return new ProjectEngineAnalysisService().solve({ ...computed, files: {} }, strategies);
  }

  /**
   * Publishes a finished analysis: tables, workbook, Word and AutoCAD drawings, in the units and
   * documents of `options`, which may differ from those at solve time without changing results.
   */
  static async exportResults(query: CadGeometry, drawing: CadDrawing | undefined, computed: ProjectComputation, solution: EngineSolution,
    options: ProjectAnalysisOptions = computed.audit.config, selection: ProjectExportSelection = { sections: true, tributary: true, metering: true }, onProgress: (message: string) => void = () => {}) {
    validateProjectReports(options.reports);
    const current: ProjectComputation = { ...computed, audit: { ...computed.audit, config: options } };
    const writeCsv = options.reports?.format !== 'xlsx';
    let word: string | undefined;
    const captured = await ReportSession.capture(writeCsv, async () => {
      const prepared = await this.exportPreparation(query, drawing, current, onProgress, selection);
      word = prepared.transformationWord;
      return new ProjectEngineAnalysisService().exportResults({ ...current, files: prepared }, solution);
    });
    const workbook = options.reports && options.reports.format !== 'csv'
      ? await this.writeWorkbook(current, captured.reports, solution.raw.map(result => result.engine), false, options.numberFormat) : undefined;
    const files: Record<string, string | Record<string, string>> = writeCsv ? { ...captured.value.files } : {};
    if (word) files.transformationWord = word;
    if (workbook) files.workbook = workbook;
    return { ...captured.value, files };
  }

  /** Files and drawings derived from the computed loads and model. */
  private static async exportPreparation(query: CadGeometry, drawing: CadDrawing | undefined, computed: ProjectComputation, onProgress: (message: string) => void,
    selection: ProjectExportSelection = { sections: true, tributary: true, metering: true }): Promise<Record<string, string>> {
    const { audit, exportContext: context } = computed;
    const options = audit.config;
    const reportUnits = new StructuralModelUnits(options.reportUnits);
    if (!options.outputDirectory.trim()) throw new Error('Selecciona la carpeta de resultados del proyecto.');
    onProgress('Exportando reportes del proyecto');
    await mkdir(options.outputDirectory, { recursive: true });
    await mkdir(options.intermediateDirectory, { recursive: true });
    const files: Record<string, string> = {};
    if (selection.sections) {
      const sections = await exportProjectSections(query, options, context.source, audit.reportPlanOrigin);
      files.sections = sections.filePath;
      if (sections.wordFilePath) files.transformationWord = sections.wordFilePath;
    }
    if (selection.tributary) {
      files.tributary = (await exportTributaryAreasCsv(audit.tributary, {
        outputDirectory: options.intermediateDirectory, fileName: `${options.id}-areas-tributarias.csv`, analysisId: options.id,
        lengthUnit: reportUnits.lengthUnit, lengthScale: reportUnits.fromLength(1),
      })).filePath;
    }
    if (selection.metering) {
      const detailFiles = await exportPreparationCsv({ id: options.id, outputDirectory: options.intermediateDirectory, reportUnits: options.reportUnits,
        planOrigin: audit.reportPlanOrigin, tributary: audit.tributary, supports: context.supports,
      }, audit.mass, audit.seismic, audit.rigidity, context.torsion, audit.placement.translation, audit.axial);
      Object.assign(files, { forces: detailFiles.seismicDetail }, detailFiles);
    }
    if (options.drawings.sections.enabled) {
      onProgress('Dibujando secciones en AutoCAD');
      await new ProjectSectionDrawingService().draw(requireDrawing(drawing), options, context.source);
    }
    if (options.drawings.tributary.enabled) {
      onProgress('Dibujando áreas tributarias en AutoCAD');
      await TributaryAreaDrawer.draw(requireDrawing(drawing), audit.tributary, options.drawings.tributary.options, projectPlanQuery(query, options.geometry, options.drawings.tributary.options.plan), areaWriter(options.numberFormat));
    }
    return files;
  }

  private static async writeWorkbook(prepared: Pick<ProjectComputation, 'audit' | 'levels'>,
    tables: ReadonlyMap<string, ReportRows>, engines: readonly string[] = [], failed = false, numberFormat = prepared.audit.config.numberFormat) {
    const { audit } = prepared;
    const units = new StructuralModelUnits(audit.config.reportUnits);
    return exportProjectWorkbook({ filePath: audit.config.reports!.excelFilePath!, id: audit.config.id, reports: tables, ...workbookCellFormat(numberFormat),
      detailDirectories: { etabs: audit.config.etabsReportsDirectory,
        ...(audit.config.sap2000 ? { sap2000: audit.config.sap2000.reportsDirectory } : {}) },
      summary: [['indicador', 'valor', 'unidad'],
        ['Proyecto', audit.config.id, ''],
        ['Estado', failed ? 'Analisis fallido; sin resultados de analisis' : engines.length ? 'Analisis completado' : 'Preparacion completa; sin resultados de analisis', ''],
        ['Motores', engines.join(', ') || 'Sin analisis', ''],
        ['Niveles', prepared.levels.length, ''],
        ['Muros por nivel', audit.coverage.sourceWallCount, ''],
        ['Peso sismico', units.fromForce(audit.mass.totalWeight), units.forceUnit],
        ...(audit.axial ? [
          ['Peso de servicio CM + CV', units.fromForce(audit.axial.totalDead + audit.axial.totalLive), units.forceUnit],
          ['Verificacion axial', audit.axial.checks.some(row => row.status === 'DEFINIR fm') ? 'Pendiente: definir fm'
            : audit.axial.checks.some(row => row.status === 'NO CUMPLE') ? 'Hay muros que no cumplen' : 'Cumple', ''],
        ] : []),
        ['Cortante basal', units.fromForce(audit.seismic.baseShear.baseShearKN), units.forceUnit],
        ['Periodo', audit.seismic.periodSeconds, 's'],
        ['Origen de coordenadas CM/CR', 'Esquina inferior izquierda del plano seleccionado', ''],
        ['Resultados CSI', 'Ejes globales del modelo; fuerzas locales conservan sus signos', ''],
        ['Datos', 'Resultados calculados por APP-ALBA. El libro es un informe; editarlo no recalcula el proyecto.', ''],
        ...audit.warnings.map(message => ['Observacion', message, ''])],
    });
  }

  /** Metering, mass, seismic loads, torsion and axial checks on the model: no file and no drawing. */
  static async computeLoads(query: CadGeometry, options: ProjectAnalysisOptions, onProgress: (message: string) => void = () => {}, preparedModel?: ComputedProjectModel, preparedLoads?: BuildingLoadPreparation) {
    if (!options.id.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(options.id)) throw new Error('Configure a valid project id.');
    if (!options.geometry.levels.length) throw new Error('Configure levels.');
    const { geometry: g, materials, metering } = options;
    // Match the material weights used in frame properties and in the external weight calculation.
    if (materials.masonry.weightPerVolume !== materials.specificWeights.masonry || materials.concrete.weightPerVolume !== materials.specificWeights.concrete) {
      throw new Error('Frame material weights must match metering specificWeights.');
    }
    const warnings: string[] = [];
    const sources = projectSources(g, warnings);
    // Freeze every input before computing anything derived from the drawing.
    await Promise.all(Object.values(sources).map(source => source.resolve(query)));
    const selectedWalls = (await sources.wallsX.resolve(query)).length + (await sources.wallsY.resolve(query)).length + (await sources.frameColumns?.resolve(query) ?? []).length;
    if (!selectedWalls) {
      throw new Error(`No se seleccionaron muros en las capas ${g.layers.wallsX}/${g.layers.wallsY}. Revisa geometry.planBounds (${JSON.stringify(g.planBounds ?? 'sin filtro')}) y las capas. planBounds usa coordenadas originales de AutoCAD en metros; placement.origin solo traslada el modelo de ETABS.`);
    }
    onProgress(preparedLoads?'Reutilizando áreas tributarias y metrado preparados':'Calculando areas tributarias y metrado por nivel');
    const preparedGeometry=preparedLoads??await (async()=>{
      const rawLoaded = await FloorMassGeometrySource.load(query, sources, g.closureTolerance);
      const rawTributary = await TributaryAreaService.analyze(query, {
        sources,
        slabBehavior:slabTributaryResolver(g.slab,g.slab.thickness,g.slabAssignments), contactTolerance: g.contactTolerance, closureTolerance: g.closureTolerance,
      });
      const { loaded, tributary } = wallOwnedFloorGeometry(rawLoaded, rawTributary, g.contactTolerance);
      return {loaded,tributary};
    })();
    const {loaded,tributary}=preparedGeometry;
    if (!tributary.slabs.length) throw new Error('No slab panels were found in the selected plan.');
    if (tributary.slabs.some(slab => Math.abs(slab.unassignedArea) > Math.max(1e-6, slab.slabArea * 1e-6))) throw new Error('Tributary areas do not cover their slabs; inspect the selected support geometry.');
    const massOptions = projectMassOptions(options, sources);
    const roofLoads = preparedLoads ? [] : parapetContributions(metering.roof.parapets ?? [], loaded, materials.specificWeights);
    const mass = preparedModel?.mass ?? (preparedLoads?buildingMassProperties(preparedLoads.mass):undefined) ?? addRoofPermanentLoads(await BuildingCenterOfMassService.calculate(query, projectSeismicMassOptions(options, massOptions), { loaded, tributary }), roofLoads);
    
    const levels = preparedModel?.mass?preparedModel.levels:g.levels.map((level, index) => ({ id: level.id, wallHeight: level.wallHeight,
      elevation: buildingLevelDimensions(g.levels,g.slab.thickness,g.baseElevation)[index]!.elevation, centerOfMass: mass.levels[index]!.result.centerOfMass }));
    const seismic = StaticSeismicLoadService.calculate(mass, levels, g.baseElevation, options.seismic);
    onProgress(preparedModel?'Asignando acciones sísmicas al modelo preparado':'Fusionando muros X/Y con columnas y armando el modelo');
    const source = preparedModel?.source ?? await loadProjectModel(query, options, sources, levels, seismic.loadCases);
    const placed = preparedModel ? {...preparedModel.placement,model:preparedModel.mass
      ? withSpatialModelActions(preparedModel.model,seismic.loadCases)
      : withSpatialModelLoads(preparedModel.model,levels.map(level=>({...level,centerOfMass:{x:level.centerOfMass.x+preparedModel.placement.translation.x,y:level.centerOfMass.y+preparedModel.placement.translation.y}})),seismic.loadCases,source.input.geometryTolerance??1e-8)}
      : placeSpatialModel(assembleProjectModel(source.input, source.columns, resolveProjectModeling(options)),g.placement);
    const rigidityOptions=options.seismic.torsion?.rigidity??{endCondition:'cantilever' as const};
    const expectedRigidityMethod=rigidityOptions.method==='unit-loads'?'unit-loads':'independent-story-walls';
    if ((preparedModel?.rigidity && preparedModel.rigidity.method!==expectedRigidityMethod) ||
        (expectedRigidityMethod==='unit-loads' && !preparedModel?.rigidity)) {
      throw new Error('Ejecuta Modelo estructural con el método de centro de rigidez seleccionado.');
    }
    const preparedRigidity=preparedModel?.rigidity ?? CenterOfRigidityService.calculate(placed.model,rigidityOptions);
    // The master point may move from an arbitrary preparation point to the calculated CM.
    const masters=new Map(placed.model.nodes.map(node=>[node.id,node]));
    const rigidity=preparedModel?.mass&&preparedModel.rigidity?preparedModel.rigidity:{...preparedRigidity,levels:preparedRigidity.levels.map(level=>{const floor=placed.model.floorConstraints.find(f=>f.levelId===level.levelId)!;const cm=masters.get(floor.masterNodeId)!;return {...level,centerOfMass:{x:cm.x,y:cm.y},deltaX:cm.x-level.centerOfRigidity.x,deltaY:cm.y-level.centerOfRigidity.y};})};

    const slabPoints = loaded.geometry.slabs.flatMap(slab => slab.geometry.points);
    const dimensions = { x: Math.max(...slabPoints.map(p => p.x)) - Math.min(...slabPoints.map(p => p.x)),
      y: Math.max(...slabPoints.map(p => p.y)) - Math.min(...slabPoints.map(p => p.y)) };
    const planPoints = [...loaded.geometry.walls, ...loaded.geometry.lintels, ...loaded.geometry.slabs].flatMap(item => item.geometry.points)
      .concat((await sources.columns.resolve(query)).flatMap(item => item.points));
    const reportPlanOrigin = { x: Math.min(...planPoints.map(point => point.x)), y: Math.min(...planPoints.map(point => point.y)) };
    const torsion = options.seismic.torsion ? SeismicTorsionService.apply(options.seismic.edition, placed.model, rigidity, options.seismic.torsion, options.seismic.caseNames, dimensions) : undefined;
    const model = withModalSpectral(torsion?.model ?? placed.model, options.seismic, mass, seismic, torsion?.levelDimensions);
    if(rigidity.method==='independent-story-walls')warnings.push('Centro de rigidez aproximado por muros independientes de cada entrepiso; no incluye acoplamiento de dinteles, alfeizares ni entre niveles.');
    const grid = options.etabs.grid;
    const etabsOptions = {
      ...etabsStrategyOptions(options.etabs,resolveProjectModeling(options)), savePath: etabsModelPath(options),
      ...(torsion ? { seismicApplication: torsion.application } : {}),
      ...(grid ? { grid: { ...grid,
        ...(grid.x ? { x: grid.x.map(x => x + placed.translation.x) } : {}),
        ...(grid.y ? { y: grid.y.map(y => y + placed.translation.y) } : {}),
      } } : {}),
    };
    const reportUnits = new StructuralModelUnits(options.reportUnits);
    const supports = projectMeteringSupports(loaded);
    const axial = preparedLoads?.axial ?? (metering.axial?.enabled
      ? await AxialLoadService.calculate(query, { loaded, tributary }, massOptions, supports, { ...metering.axial, roofLiveLoadPerArea:metering.axial.roofLiveLoadPerArea ?? metering.roof.liveLoadPerArea, density:metering.axial.density??{floorAreaM2:planOutlineArea([...loaded.geometry.walls,...loaded.geometry.lintels,...loaded.geometry.slabs].map(item=>item.geometry).concat(await sources.columns.resolve(query)),tributary.slabs.map(slab=>slab.slabPolygon)),areaConfirmed:true,stories:g.levels.length,zoneFactor:options.seismic.zoneFactor,useFactor:options.seismic.useFactor,soilFactor:options.seismic.soilFactor} }, roofLoads,
        axialWallLengths(loaded, await sources.columns.resolve(query), g.contactTolerance)) : undefined);
    if (axial?.checks.some(row => row.status === 'DEFINIR fm')) warnings.push('Verificacion axial pendiente: define metering.axial.fm en tf/m2 desde la interfaz; en TypeScript convierte a kPa. El metrado de servicio si esta calculado.');
    const axialFailures = axial?.checks.filter(row => row.status === 'NO CUMPLE') ?? [];
    if (axialFailures.length) warnings.push(`Verificacion axial: NO CUMPLE en ${axialFailures.map(row => row.tag).join(', ')}. Revisa el informe axial del primer nivel.`);
    const audit = { units: { internal: 'kN-m', reports: reportUnits.labels }, config: options,
      selection: await Promise.all(Object.entries(sources).map(async ([name, selector]) => ({ name, handles: (await selector.resolve(query)).map(item => item.handle) }))),
      mass, axial, seismic, rigidity, torsion: torsion ? { application: torsion.application, rows: torsion.rows } : undefined, tributary, sections: source.sectionResults, coverage: source.coverage,
      placement: { sourceOrigin: placed.sourceOrigin, origin: placed.origin, translation: placed.translation },
      reportPlanOrigin,
      model, warnings: [...warnings, ...mass.warnings, ...tributary.warnings, ...source.warnings],
    };
    return { model, etabsOptions, audit, levels, exportContext: { source, supports, torsion } };
  }

  static async analyze(prepared: Awaited<ReturnType<typeof ProjectAnalysisWorkflow.prepare>>, strategies: readonly SpatialStructuralAnalysisStrategy[]) {
    const reporting = prepared.audit.config.reports;
    validateProjectReports(reporting);
    const writeCsv = reporting?.format !== 'xlsx';
    const captured = await ReportSession.capture(writeCsv, () => new ProjectEngineAnalysisService().analyze(prepared, strategies)).catch(async error => {
      if (reporting && reporting.format !== 'csv') {
        try { await this.writeWorkbook(prepared, prepared.reportTables, [], true); }
        catch (saveError) { throw new AggregateError([error, saveError], 'El analisis fallo y no se pudo actualizar el estado del Excel.'); }
      }
      throw error;
    });
    const report = captured.value;
    const tables = new Map([...prepared.reportTables, ...captured.reports]);
    const workbook = reporting && reporting.format !== 'csv'
      ? await this.writeWorkbook(prepared, tables, strategies.map(strategy => strategy.engine)) : undefined;
    const files: Record<string, string | Record<string, string>> = writeCsv ? { ...report.files } : {};
    if (workbook) files.workbook = workbook;
    return { ...report, files };
  }

  
}

/** Where ETABS saves the model: the file the engineer chose, or one named after the project in its output folder. */
const etabsModelPath = (options: { id: string; outputDirectory: string; etabs: { modelPath?: string } }) => options.etabs.modelPath ?? join(options.outputDirectory, `${options.id}.edb`);

/** Plan context uses the same coordinate units and selection bounds as the areas. */
function projectPlanQuery(query: CadGeometry, g: ProjectAnalysisOptions['geometry'],plan?:TributaryPlanOptions) {
  TributaryPlanDrawer.validate(plan);
  return { getGeometryByLayer: (layer: LayerReference) => new PlanGeometrySelector(
    new ScaledGeometrySelector(new ByLayer(layer), g.drawingLengthUnit), g.planBounds,
  ).resolve(query) };
}

function projectSources(g: ProjectAnalysisOptions['geometry'], warnings: string[], includeSlabs = true) {
    const select = (layer: LayerReference) => new PlanGeometrySelector(new DistinctGeometrySelector(
      new ScaledGeometrySelector(new ByLayer(layer), g.drawingLengthUnit), 1e-6,
      duplicate => warnings.push(`Coincident geometry ${duplicate.duplicateHandle} excluded; retained ${duplicate.keptHandle}.`),
    ), g.planBounds);
    return {
      wallsX: select(g.layers.wallsX), wallsY: select(g.layers.wallsY), lintels: select(g.layers.lintels), columns: select(g.layers.columns),
      ...(includeSlabs && g.layers.slabs ? { slabs: select(g.layers.slabs) } : {}),
      ...(g.layers.sills ? { sills: select(g.layers.sills) } : {}),
      ...(g.layers.frameColumns ? { frameColumns: select(g.layers.frameColumns) } : {}),
      ...(g.layers.beams ? { beams: select(g.layers.beams) } : {}),
      ...(g.layers.braces ? { braces: select(g.layers.braces) } : {}),
    };
}

async function loadProjectModel(query: CadGeometry, options: ProjectAnalysisOptions,
  sources: ReturnType<typeof projectSources>, levels: readonly SpatialLevelInput[], loadCases: readonly SpatialLoadCaseInput[]) {
  return AutoCadSpatialModelSource.load(query, { ...await modelSourceOptions(query, options, sources), levels, loadCases });
}

/** What the model is loaded with, wherever it is: the project's options and the slab that collaborates with each lintel. */
async function modelSourceOptions(query: CadGeometry, options: ProjectModelOptions, sources: AutoCadStructuralSources) {
  const lintelSlab = await collaboratingSlab(query, options);
  return { ...projectModelOptions(options, sources), ...(lintelSlab ? { lintelSlab } : {}) };
}

/**
 * The slab panels of the plan, drawn or found between the walls, each with the flange it gives a lintel beside it: its
 * own thickness for a solid slab, the top slab's for a joist slab. None when the project analyses lintels alone.
 */
async function collaboratingSlab(query: CadGeometry, options: ProjectModelOptions) {
  const { geometry: g } = options, slab = g.lintel.slab;
  if (!slab) return undefined;
  if (!(slab.perSide > 0)) throw new Error('El ancho de la losa colaborante del dintel debe ser positivo.');
  if (slab.flange === 'topping' && !(slab.topping! > 0)) throw new Error('Indica el espesor de la losa superior del aligerado para la losa colaborante del dintel.');
  const loaded = await FloorMassGeometrySource.load(query, projectSources(g, [], true), g.closureTolerance);
  const regime = slabRegimeResolver(g.slab, g.slabAssignments);
  const slabs = loaded.geometry.slabs.filter((item) => item.geometry.closed && item.geometry.points.length >= 3).map((item) => ({
    ring: toRing(item.geometry),
    thickness: slab.flange === 'topping' ? slab.topping! : (item.panelId ? regime(item.panelId).thickness : undefined) ?? g.slab.thickness,
  }));
  return { perSide: slab.perSide, slabs, ...(slab.torsion === 'rectangles' ? { torsion: slab.torsion } : {}) };
}

function projectModelOptions(options: ProjectModelOptions, sources: AutoCadStructuralSources) {
  const { geometry: g, materials } = options;
  const { outOfPlaneStiffnessRatio } = resolveProjectModeling(options);
  return {
    id: options.id, sources, baseElevation: g.baseElevation,
    wallMaterial: materials.masonry, lintelMaterial: materials.concrete,
    ...(materials.objects ? { wallMaterials: materials.objects } : {}),
    ...(materials.frames ? { frameMembers: materials.frames } : {}),
    ...(g.objectLevels ? { objectLevels: g.objectLevels } : {}),
    lintelDepths: g.lintel.depths,
    ...(outOfPlaneStiffnessRatio !== undefined ? { outOfPlaneStiffnessRatio } : {}),
    ...(g.sectionPlacement ? { sectionPlacement: g.sectionPlacement } : {}),
    ...(g.transverseLengthFormula ? {transverseLengthLimiter:transverseLengthFormulaAdapter(g.transverseLengthFormula)} : {}),
    captureTransformationTrace: !!options.documents?.wallTransformation?.enabled,
    ...sillHeightsOf(g.sill), ...(g.sill?.integrated?.length ? { integratedSills: g.sill.integrated } : {}), ...(g.stairs?.length ? { stairs: g.stairs } : {}), slabThickness: g.slab.thickness,
    solera: { ...(g.solera.stiffnessFactor !== undefined ? { stiffnessFactor: g.solera.stiffnessFactor } : {}), material: materials.concrete, depthsByLevel:Object.fromEntries(buildingLevelDimensions(g.levels,g.slab.thickness,g.baseElevation).map(level=>[level.id,level.bondBeamDepth])) }, contactTolerance: g.contactTolerance,
  };
}

/** The diaphragm masses and what the modal analysis needs; a static analysis leaves the model as it is. */
function withModalSpectral(model: SpatialStructuralModel, options: ProjectAnalysisOptions['seismic'], mass: BuildingCenterOfMassResult,
  seismic: ReturnType<typeof StaticSeismicLoadService.calculate>, dimensions: Readonly<Record<string, { x: number; y: number }>> | undefined): SpatialStructuralModel {
  if (!options.modal?.cases.length) return model;
  const systems = seismic.directions && { x: seismic.directions.x.system, y: seismic.directions.y.system };
  const { directionSystemParameters } = e030Edition(seismic.input.edition).systems;
  return {
    ...withDiaphragmMasses(model, mass.levels.map(level => ({ id: level.id, ...level.result }))),
    modalSpectral: {
      edition: seismic.input.edition, zone: options.modal.zone, soilProfile: options.modal.soilProfile, ...(options.modal.vs30Mps === undefined ? {} : { vs30Mps: options.modal.vs30Mps }),
      useFactor: seismic.input.useFactor, reductionFactor: seismic.input.reductionFactor, seismicWeightKN: mass.totalWeight, baseElevation: model.baseElevation,
      regular: (options.irregularityHeightFactor ?? 1) === 1 && (options.irregularityPlanFactor ?? 1) === 1,
      staticBaseShearKN: seismic.baseShear.baseShearKN, combination: options.modal.combination, dampingRatio: options.modal.dampingRatio ?? 0.05,
      ...(options.modal.numberOfModes ? { numberOfModes: options.modal.numberOfModes } : {}),
      cases: options.modal.cases, ...(dimensions ? { dimensions } : {}),
      ...(systems ? { driftMaterial: directionSystemParameters(systems.x as StructuralSystem).driftMaterial } : {}),
      // Each direction its own spectrum and minimum shear (E.030 22.1, 29.4).
      ...(systems && systems.x !== systems.y ? { byDirection: Object.fromEntries((['x', 'y'] as const).map((direction) => [direction, {
        reductionFactor: seismic.directions![direction].input.reductionFactor, staticBaseShearKN: seismic.directions![direction].baseShear.baseShearKN,
        driftMaterial: directionSystemParameters(systems[direction] as StructuralSystem).driftMaterial }])) as NonNullable<NonNullable<SpatialStructuralModel['modalSpectral']>['byDirection']> } : {}),
    },
  };
}

function projectMassOptions(options: ProjectAnalysisOptions, sources: ReturnType<typeof projectSources>): BuildingCenterOfMassOptions {
  const { geometry: g, materials, metering } = options;
    return {
      areaWeights: metering.areaWeights ?? [],
      wallCoatings: metering.wallCoatings ?? [],
      levels: g.levels.map((level, i) => ({ ...level, sources, slab: g.slab, ...(g.slabAssignments?{slabAssignments:g.slabAssignments}:{}),
        liveLoadPerArea: metering.liveLoadPerArea,
        seismicLiveLoadFactor: i === g.levels.length - 1 ? metering.roof.seismicLiveLoadFactor : metering.seismicLiveLoadFactor,
        lintelDepths: g.lintel.depths, ...sillHeightsOf(g.sill), plasterThickness: g.plasterThickness, closureTolerance: g.closureTolerance })),
      baseElevation:g.baseElevation,slabThickness: g.slab.thickness, metering: { type: 'seismic', alpha: metering.seismicLiveLoadFactor },
      specificWeights: { ...materials.specificWeights, masonry: specificWeightByObject(materials.specificWeights.masonry, materials.objects && Object.fromEntries(Object.entries(materials.objects).map(([handle, material]) => [handle, material.weightPerVolume!]))) }, includePlaster: metering.includePlaster, includeBondBeams: metering.includeBondBeams,
      ...(materials.objects ? { wallsWithoutBondBeam: Object.keys(materials.objects) } : {}),
    };
}

/** Seismic floor attribution is separate from physical service-storey attribution. */
function projectSeismicMassOptions(options:ProjectAnalysisOptions,building:BuildingCenterOfMassOptions):BuildingCenterOfMassOptions {
  return {...building,levels:building.levels.map((level,index)=>index===building.levels.length-1 ? {...level,liveLoadPerArea:options.metering.roof.liveLoadPerArea} : level)};
}

function projectMeteringSupports(loaded: Awaited<ReturnType<typeof FloorMassGeometrySource.load>>) {
    const tags = new Map([...loaded.geometry.walls, ...loaded.geometry.lintels].map(item => [item.geometry.handle, item.tag]));
    return loaded.sourceGeometry.supports.filter(support => support.kind !== 'lintel').map(support => ({ handle: support.geometry.handle,
      length: maxWidth(toRing(support.geometry)), thickness: minWidth(toRing(support.geometry)), tag: tags.get(support.geometry.handle) ?? 'Sin etiqueta',
      category: support.kind === 'wall-x' ? 'Muros X' as const : 'Muros Y' as const }));
}

async function exportProjectSections(query: CadGeometry, options: ProjectAnalysisOptions,
  source: Awaited<ReturnType<typeof AutoCadSpatialModelSource.load>>, reportPlanOrigin: { x: number; y: number }) {
  const { materials } = options;
  const reportUnits = new StructuralModelUnits(options.reportUnits);
    const report = await exportWallSectionsCsv([...source.sectionResults.x, ...source.sectionResults.y], {
      outputDirectory: options.intermediateDirectory, fileName: `${options.id}-secciones.csv`, analysisId: options.id,
      lengthUnit: reportUnits.lengthUnit, lengthScale: reportUnits.fromLength(1), includeUnits: true, coordinateOrigin: reportPlanOrigin,
      generatedAt: new Date().toISOString(), transformationFactor: materials.concrete.elasticModulus / materials.masonry.elasticModulus,
      tags: await query.getTagsByHandles(source.input.walls.length ? [...source.sectionResults.x, ...source.sectionResults.y].map(wall => wall.reference.handle) : []),
    });
    const wordFilePath = await new WallTransformationProjectReport().export(query, options, source);
    return { ...report, ...(wordFilePath ? { wordFilePath } : {}) };
}

/** Prepared structural topology and section properties, without seismic cases. */
/** The project's way of writing an area on the plan. */
function areaWriter(numberFormat: NumberFormatSettings | undefined) {
  if (!numberFormat) return undefined;
  const numbers = new NumberFormatter(numberFormat);
  return (value: number) => numbers.format(value, { category: 'area' });
}

/** The project's format as cell formats, by what each column of a report holds. */
function workbookCellFormat(numberFormat: NumberFormatSettings | undefined) {
  if (!numberFormat) return {};
  const numbers = new NumberFormatter(numberFormat);
  return { cellFormat: (header: string, scientific: boolean) => numbers.spreadsheet(/deriva/i.test(header) ? 'drift' : /despl/i.test(header) ? 'displacement' : undefined, scientific) };
}

/** Solves J of several outlines at once; a value left out is solved, and reported if it fails, where it is needed. */
export type TorsionSolver = (contours: readonly (readonly Point2[])[]) => Promise<readonly (number | undefined)[]>;
export type ComputedProjectModel=Awaited<ReturnType<typeof ProjectAnalysisWorkflow.computeModel>> & {mass?:BuildingCenterOfMassResult;rigidity?:import('@app-alba/structural-core/seismic/CenterOfRigidityService').CenterOfRigidityResult};
export type PreparedProjectModel=Awaited<ReturnType<typeof ProjectAnalysisWorkflow.prepareModel>>;
/** Computed loads and model, before any report, drawing or engine. */
export type ProjectComputation=Awaited<ReturnType<typeof ProjectAnalysisWorkflow.computeLoads>>;
/** Which preparation tables are published; analysis tables always are. */
export interface ProjectExportSelection {sections:boolean;tributary:boolean;metering:boolean}

function requireDrawing(drawing:CadDrawing|undefined):CadDrawing{if(!drawing)throw new Error('La configuración solicita dibujos en AutoCAD; conecta el documento de destino.');return drawing;}

/** The heights of the sills, as the configuration gives them: the typical one and those of each sill. */
function sillHeightsOf(sill: NonNullable<ProjectAnalysisOptions['geometry']['sill']> | undefined): SillHeights {
  return { ...(sill?.height !== undefined ? { sillHeight: sill.height } : {}), ...(sill?.heights ? { sillHeights: sill.heights } : {}) };
}
