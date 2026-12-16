import type {PreparedBuildingLoadsProvider} from './BuildingVerificationService.js';
import { randomUUID } from 'node:crypto';
import { ProjectAnalysisWorkflow, buildingProjectOptions, type AnalysisEngineFactory, type AnalysisEngineHandle, type EngineSolution, type ProjectComputation } from '@app-alba/structural-analysis/project';
import type { StructuralAnalysisInput, StructuralAnalysisResult } from '../shared/contracts.js';
import type { AnalysisResultStore } from './AnalysisResultStore.js';
import type { CadGeometrySource, PreparedModelProvider } from './StructuralModelService.js';
import { summarizeProjectAnalysis } from './ProjectAnalysisSummary.js';
import { ENGINE_LABELS } from '../shared/engines.js';
export type ProgressSink = (message: string) => void;

/** A finished analysis kept for publication: its computed loads, solution and frozen geometry. */
export interface SolvedAnalysis {
    id: string;
    query: CadGeometrySource;
    computed: ProjectComputation;
    solution: EngineSolution;
}

export interface SolvedAnalysisProvider {
    isAvailable(analysisId: string): boolean;
    require(analysisId: string): SolvedAnalysis;
}

/** Runs the analysis on the prepared model. No AutoCAD session, report or drawing is involved. */
export class StructuralAnalysisService implements SolvedAnalysisProvider {
    private readonly engines: AnalysisEngineFactory;
    private readonly results: AnalysisResultStore;
    private current: SolvedAnalysis | undefined;
    public constructor(engines: AnalysisEngineFactory, results: AnalysisResultStore, private readonly models: PreparedModelProvider, private readonly loads:PreparedBuildingLoadsProvider) {
        this.engines = engines;
        this.results = results;
    }
    public isAvailable(analysisId: string): boolean {
        return this.current?.id === analysisId;
    }
    public require(analysisId: string): SolvedAnalysis {
        if (!this.current || this.current.id !== analysisId)
            throw new Error('El análisis ya no está disponible. Ejecuta el análisis antes de exportar.');
        return this.current;
    }
    public async analyze(input: StructuralAnalysisInput, progress: ProgressSink): Promise<StructuralAnalysisResult> {
        if (!input.engines.length)
            throw new Error('Selecciona al menos un motor de análisis.');
        this.current = undefined;
        const project = buildingProjectOptions(input.settings);
        const snapshot = this.models.require(input);
        if(!snapshot.prepared.mass||!snapshot.prepared.rigidity)throw new Error('Ejecuta Modelo estructural para preparar los centros de masa y rigidez.');
        const metering=this.loads.require({input:input.settings.building,geometry:input.geometry,...(input.loadsPreparationId?{preparationId:input.loadsPreparationId}:{})});
        const computed = await ProjectAnalysisWorkflow.computeLoads(snapshot.query, project, progress, snapshot.prepared,metering);
        const handles: AnalysisEngineHandle[] = [];
        try {
            for (const engine of input.engines) {
                progress(`Ejecutando ${ENGINE_LABELS[engine] ?? engine}`);
                handles.push(await this.engines.create(engine, { project, csiOptions: computed.etabsOptions, connections: { etabs: {}, sap2000: {} } }));
            }
            const solution = await ProjectAnalysisWorkflow.solve(computed, handles.map((handle) => handle.strategy));
            this.current = { id: randomUUID(), query: snapshot.query, computed, solution };
            this.results.publish(input.preparationId, [solution.internal.openSees ?? undefined, solution.internal.etabs ?? undefined, solution.internal.sap2000 ?? undefined, solution.internal.simplified ?? undefined]);
            return summarizeProjectAnalysis(computed, solution, this.current.id);
        }
        finally {
            await Promise.allSettled(handles.map((handle) => handle.close()));
        }
    }
}
