import { join } from 'node:path';
import { BuildingShearVerification } from '@app-alba/building-analysis';
import { writeTableWorkbook, writeTablesWorkbook } from '@app-alba/report-excel';
import type { AlbaDesktopApi, BackendMethod, ComputeMethod, ProgressReport, Workbook, WorkbookTable } from '../shared/contracts.js';
import { AnalysisResultStore } from '../services/AnalysisResultStore.js';
import { createAnalysisEngines, type CsiHosts } from '../services/AnalysisEngines.js';
import { AutoCadConnectionService } from '../services/AutoCadConnectionService.js';
import { BridgeMonitor } from '../services/BridgeMonitor.js';
import { BuildingVerificationService } from '../services/BuildingVerificationService.js';
import { compileReport } from '../services/CalculationReportService.js';
import { writeCadScene } from '../services/CadSceneWriter.js';
import { CsiHostService, ETABS_PRODUCT, SAP2000_PRODUCT } from '../services/CsiHostService.js';
import { CsiInstallationService, programFolders } from '../services/CsiInstallationService.js';
import { DocumentationService } from '../services/DocumentationService.js';
import { GeometryImportService } from '../services/GeometryImportService.js';
import { MasonryDesignService } from '../services/MasonryDesignService.js';
import { torsionSolver } from '../services/TorsionService.js';
import { OpenSeesAnalysisRunner } from '../services/OpenSeesAnalysisRunner.js';
import { PushoverService } from '../services/PushoverService.js';
import { RevitExportService } from '../services/RevitExportService.js';
import { SafeExportService } from '../services/SafeExportService.js';
import { connectConstructionCost } from '../services/budget/ConstructionCostBudget.js';
import { ConstructionCostHost } from '../services/budget/ConstructionCostHost.js';
import type { RuntimePaths } from '../services/RuntimePaths.js';
import { StructuralAnalysisService } from '../services/StructuralAnalysisService.js';
import { StructuralModelService } from '../services/StructuralModelService.js';
import { TimeHistoryService } from '../services/TimeHistoryService.js';

/** A line of progress of the call running, for whoever made it. */
export type Progress = (progress: ProgressReport) => void;

/** How the backend answers each method: with the arguments of the interface's call, and where its progress goes. */
type Handlers<K extends BackendMethod> = {
  [M in K]: (args: Parameters<AlbaDesktopApi[M]>, progress: Progress) => ReturnType<AlbaDesktopApi[M]>;
};

/** The files the backend builds, for the platform to place where the engineer wants them. */
export interface FileBuilders {
  tableWorkbook(table: WorkbookTable): Promise<Uint8Array>;
  workbook(book: Workbook): Promise<Uint8Array>;
  /** The calculation report compiled from its Typst source. */
  calculationReport(document: import('@app-alba/calculation-report').ReportDocument): Promise<Uint8Array>;
}

export interface AlbaBackendOptions {
  paths: RuntimePaths;
  /** Whether AutoCAD, ETABS, SAP2000 and Revit, on the same computer, are reached: on the desktop, not on a server. */
  integrations: boolean;
}

/**
 * The backend of the interface, whatever carries its calls: Electron's IPC on the desktop, HTTP on a server. It owns
 * the services and their state, the structural model and the results in memory, and answers by method name.
 */
export interface AlbaBackend {
  readonly methods: readonly BackendMethod[];
  call(method: BackendMethod, args: readonly unknown[], progress: Progress): Promise<unknown>;
  readonly files: FileBuilders;
  close(): Promise<void>;
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** The work's result as the interface takes it: its data, or why it failed. */
async function attempt<T>(work: () => T | Promise<T>): Promise<{ ok: true; data: Awaited<T> } | { ok: false; message: string }> {
  try { return { ok: true, data: await work() }; } catch (error) { return { ok: false, message: message(error) }; }
}

/** Composition root of the backend: the only place that chooses its concrete implementations. */
export function createAlbaBackend({ paths, integrations }: AlbaBackendOptions): AlbaBackend {
  const analysisResults = new AnalysisResultStore();
  const masonryDesign = new MasonryDesignService(paths.masonryWorker);
  const buildingVerification = new BuildingVerificationService();
  const structuralModels = new StructuralModelService(new OpenSeesAnalysisRunner(paths), buildingVerification, torsionSolver(paths.torsionWorker));
  const timeHistory = new TimeHistoryService(structuralModels, new OpenSeesAnalysisRunner(paths));
  const pushover = new PushoverService(structuralModels, new OpenSeesAnalysisRunner(paths));
  const installations = new CsiInstallationService(join(paths.userData, 'csi-installations.json'), programFolders());
  const csi: CsiHosts | undefined = integrations ? {
    etabs: new CsiHostService(paths, ETABS_PRODUCT, () => installations.executable('etabs')),
    sap2000: new CsiHostService(paths, SAP2000_PRODUCT, () => installations.executable('sap2000')),
  } : undefined;
  const structuralAnalysis = new StructuralAnalysisService(createAnalysisEngines(new OpenSeesAnalysisRunner(paths), csi), analysisResults, structuralModels, buildingVerification);

  const compute: Handlers<ComputeMethod> = {
    verifyLocalShear: async ([request]) => attempt(() => new BuildingShearVerification().calculate(request)),
    calculateBuildingMetering: ([request]) => attempt(() => buildingVerification.calculateMetering(request)),
    verifyBuildingAxial: ([request]) => attempt(() => buildingVerification.verify(request)),
    calculateBuildingStructuring: ([request]) => attempt(() => buildingVerification.calculateStructuring(request)),
    isBuildingLoadsAvailable: async ([request]) => buildingVerification.isAvailable(request),
    calculateBuildingVerification: ([request]) => attempt(() => buildingVerification.calculate(request)),
    prepareStructuralModel: ([request], progress) => { analysisResults.clear(); return attempt(() => structuralModels.prepare(request, progress)); },
    isStructuralModelAvailable: async ([reference]) => structuralModels.isAvailable(reference),
    isAnalysisAvailable: async ([analysisId]) => structuralAnalysis.isAvailable(analysisId),
    runStructuralAnalysis: ([input], progress) => { analysisResults.clear(); return attempt(() => structuralAnalysis.analyze(input, progress)); },
    diaphragmStiffness: ([reference]) => attempt(() => structuralModels.diaphragmStiffness(reference)),
    runTimeHistory: ([request], progress) => attempt(() => timeHistory.analyze(request, progress)),
    runPushover: ([request], progress) => attempt(() => pushover.analyze(request, progress)),
    floorMotion: ([request]) => attempt(() => timeHistory.floorMotion(request)),
    runMasonryDesign: ([request]) => masonryDesign.run(request),
    runMasonryDesignBatch: ([requests]) => masonryDesign.runBatch(requests),
    cancelMasonryDesign: async () => masonryDesign.cancel(),
    importMasonryDemands: async ([request]) => masonryDesign.import(request),
    getMasonryAnalysisSources: async () => analysisResults.list(),
  };

  let closeIntegrations = async () => {};
  let handlers: Partial<Handlers<BackendMethod>> = compute;
  if (csi) {
    const cad = new AutoCadConnectionService(), bridges = new BridgeMonitor(() => cad.state() === 'connected');
    const geometry = new GeometryImportService(cad.importSession), revit = new RevitExportService(join(paths.userData, 'revit-families')), safe = new SafeExportService(paths, () => installations.executable('safe')), costs = new ConstructionCostHost();
    const documentation = new DocumentationService(cad.session, structuralAnalysis);
    const desktop: Handlers<Exclude<BackendMethod, ComputeMethod>> = {
      cadConnectionState: async () => cad.state(),
      cadImportContext: ([action, documentId]) => attempt(() => {
        if (!['connect', 'refresh', 'disconnect', 'snapshot'].includes(action)) throw new Error('Acción CAD inválida.');
        if (documentId !== undefined && typeof documentId !== 'string') throw new Error('Dibujo inválido.');
        return cad.context(action, documentId);
      }),
      importGeometry: ([request]) => attempt(() => geometry.import(request)),
      exportCad: ([request], progress) => attempt(() => request.newDrawing
        ? cad.inNewDrawing(request.drawingUnit, (target) => writeCadScene(target, request, progress))
        : request.file
        ? cad.toFile(request.file, request.drawingUnit, (target) => writeCadScene(target, request, progress))
        : cad.session(({ drawing, layers, recolor, dimensionStyle, textStyle, layerLook, linetypeScale, plot }) => writeCadScene({ drawing, layers: layers ?? (async () => []), recolor: recolor ?? (async () => {}),
          dimensionStyle: dimensionStyle ?? (async () => {}), ...(textStyle ? { textStyle } : {}), ...(layerLook ? { layerLook } : {}), ...(linetypeScale ? { linetypeScale } : {}), ...(plot ? { plot } : {}) }, request, progress))),
      generateDocumentation: ([request], progress) => attempt(() => documentation.generate(request, progress)),
      getBridgeStatuses: () => bridges.getStatuses(),
      launchEtabsHost: () => csi.etabs.launch(),
      csiInstallations: () => installations.list(),
      detectCsiInstallations: () => installations.detect(),
      selectCsiInstallation: ([program, executable]) => installations.select(program, executable),
      revitCatalog: () => attempt(() => revit.catalog()),
      createRevitBeamFamily: ([request]) => attempt(() => revit.beamFamily(request.width, request.depth)),
      exportToRevit: ([request], progress) => attempt(() => revit.export(request.model, request.choice, progress)),
      exportRevitIfc: ([request]) => attempt(() => revit.ifc(request.path)),
      exportToSafe: ([request], progress) => attempt(() => safe.export(request.model, progress)),
      budgetProjects: ([connection]) => attempt(async () => (await connectConstructionCost(connection, costs)).projects()),
      budgetBooks: ([{ connection, projectId, modelCode }]) => attempt(async () => (await connectConstructionCost(connection, costs)).books(projectId, modelCode)),
      exportToBudget: ([{ connection, ...capture }]) => attempt(async () => (await connectConstructionCost(connection, costs)).capture(capture)),
    };
    handlers = { ...compute, ...desktop };
    closeIntegrations = async () => { await cad.close(); csi.etabs.close(); csi.sap2000.close(); costs.stop(); };
  }

  return {
    methods: Object.keys(handlers) as BackendMethod[],
    call(method, args, progress) {
      const handler = handlers[method] as ((args: readonly unknown[], progress: Progress) => Promise<unknown>) | undefined;
      return handler ? handler(args, progress) : Promise.reject(new Error(`${method} no está disponible en este servidor.`));
    },
    files: {
      tableWorkbook: (table) => writeTableWorkbook(table),
      workbook: (book) => writeTablesWorkbook(book.sheets, { formulas: book.formulas === true }),
      calculationReport: async (document) => compileReport(document),
    },
    async close() { masonryDesign.close(); await closeIntegrations(); },
  };
}
