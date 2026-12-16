import {designAnalysis} from '../project/designAnalysis.js';
import {seismicCombinationsOf} from '../project/seismicCombinations.js';
import {STAGES,projectStages,stageAllowsNext,stageRequirement,stageStatus} from '../project/stages.js';
import type { AlbaDesktopApi } from '../../shared/contracts.js';
import { CSI_MODEL_FILES, ENGINE_LABELS, type CsiEngine, type StructuralEngine } from '../../shared/engines.js';
import { projectFolder } from '../project/projectFolder.js';
import { FLOW_ORDER, JOBS, isJobCurrent, jobUpstream, type Requirement, missingText } from '../project/jobs.js';
import {analysisGeometry as effectiveGeometry} from '../project/analysisGeometry.js';
import {structuralModelReference} from '../project/modelReference.js';
import {pushoverRequest} from '../project/pushover.js';
import { projectVerificationInput, toBuildingProjectSettings, toStructuringInput, type JobData, type JobId, type JobRecord, type ProjectDocument } from '../project/ProjectDocument.js';
export type DesktopGateway = Pick<AlbaDesktopApi, 'prepareStructuralModel' | 'isStructuralModelAvailable' | 'isAnalysisAvailable' | 'verifyLocalShear' | 'calculateBuildingMetering' | 'verifyBuildingAxial' | 'calculateBuildingStructuring' | 'isBuildingLoadsAvailable' | 'calculateBuildingVerification' | 'runStructuralAnalysis' | 'runTimeHistory' | 'runPushover' | 'generateDocumentation'>;
export type LogLevel = 'info' | 'warning' | 'error';
/** State owner seen by the coordinator: the current document and where results go. */
export interface CoordinatorHost {
    document(): ProjectDocument;
    invalidate?(id: JobId): void;
    commit<K extends JobId>(id: K, record: JobRecord<JobData[K]>): void;
    log(level: LogLevel, message: string): void;
    /** A job could not start: the first thing it lacks, for the engineer to set. */
    requireInput?(requirement: Requirement): void;
    /** A job of the flow is about to run: the index-th of total. */
    flowStep?(job: JobId, index: number, total: number): void;
    /** The folder a job writes its files in, asked when it runs; undefined when the engineer cancels. */
    chooseFolder(): Promise<string | undefined>;
    /** Where, and under what name, a CSI engine saves its model, proposed at `base` (without extension) or where the project is; undefined when the engineer cancels. */
    chooseModelPath(engine: CsiEngine, base?: string): Promise<string | undefined>;
}
type Response<T> = {
    ok: true;
    data: T;
} | {
    ok: false;
    message: string;
};
type Runner<K extends JobId> = (document: ProjectDocument) => Promise<Response<JobData[K]>>;
/**
 * Runs jobs in dependency order through the desktop gateway. It never computes results:
 * every record holds what the backend returned, stamped with the inputs it read.
 */
export class WorkflowCoordinator {
    private readonly runners: {
        [K in JobId]?: Runner<K>;
    };
    private sequence = 0;
    public constructor(private readonly gateway: DesktopGateway, private readonly host: CoordinatorHost, private readonly now: () => Date = () => new Date()) {
        this.runners = {
            'local-shear':document=>this.gateway.verifyLocalShear({input:toBuildingProjectSettings(document.settings).building,metering:document.jobs.metering!.data,verification:document.jobs.verification!.data,analysis:designAnalysis(document.jobs.analysis!.data,seismicCombinationsOf(document.settings)),...(document.settings.firstStoryCracked===undefined?{}:{firstStoryCracked:document.settings.firstStoryCracked}),...(document.settings.elasticForces?{elasticForces:document.settings.elasticForces}:{})}),
            geometry:async document=>({ok:true,data:{entityCount:Object.values(effectiveGeometry(document.settings).layers).reduce((sum,items)=>sum+items.length,0)}}),
            metering:document=>this.gateway.calculateBuildingMetering({input:projectVerificationInput(document.settings),geometry:effectiveGeometry(document.settings)}),
            structuring:document=>this.gateway.calculateBuildingStructuring({input:toStructuringInput(document.settings),geometry:effectiveGeometry(document.settings)}),
            model:async document=>{
                if(document.jobs.model&&await this.heldInMemory('model',document))return {ok:true,data:document.jobs.model.data};
                return this.gateway.prepareStructuralModel({settings:toBuildingProjectSettings(document.settings),geometry:effectiveGeometry(document.settings),...(document.jobs.metering?.data.preparedLoadsId?{loadsPreparationId:document.jobs.metering.data.preparedLoadsId}:{})});
            },
            verification:document=>this.gateway.verifyBuildingAxial({input:projectVerificationInput(document.settings),geometry:effectiveGeometry(document.settings),...(document.jobs.metering!.data.preparedLoadsId?{preparationId:document.jobs.metering!.data.preparedLoadsId}:{})}),
            // Only ETABS writes while solving: the model file it keeps.
            analysis: (document) => this.withModels(document.settings.engines, (folder, models) => this.gateway.runStructuralAnalysis({ settings: toBuildingProjectSettings(document.settings, folder, models), geometry: effectiveGeometry(document.settings), engines: document.settings.engines, preparationId: document.jobs.model!.data.preparationId,...(document.jobs.metering?.data.preparedLoadsId?{loadsPreparationId:document.jobs.metering.data.preparedLoadsId}:{}) })),
            'time-history': (document) => this.gateway.runTimeHistory({ model: structuralModelReference(document), pairs: document.settings.timeHistory!.pairs, dampingRatio: document.settings.timeHistory!.dampingRatio, rotate: document.settings.timeHistory!.rotate }),
            pushover: async (document) => { try { return await this.gateway.runPushover(pushoverRequest(document)); } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) }; } },
            documentation: (document) => this.inFolder(true, (folder) => this.gateway.generateDocumentation({ settings: toBuildingProjectSettings(document.settings, folder), analysisId: document.jobs.analysis!.data.analysisId, selection: document.settings.documentation })),
        };
    }
    /** Work that writes files, in the folder the engineer chooses for it when it does; none asked when it writes nothing. */
    private async inFolder<T>(writes: boolean, work: (folder: string) => Promise<Response<T>>): Promise<Response<T>> {
        if (!writes) return work('');
        const folder = await this.host.chooseFolder();
        return folder ? work(folder) : { ok: false, message: 'no se eligió una carpeta.' };
    }
    /**
     * Work that saves CSI models, each where and under the name the engineer chooses for it; the second proposed beside
     * the first, under its name. The other files go to the folder of the first. None asked when no CSI engine runs.
     */
    private async withModels<T>(engines: readonly StructuralEngine[], work: (folder: string, models: Partial<Record<CsiEngine, string>>) => Promise<Response<T>>): Promise<Response<T>> {
        const models: Partial<Record<CsiEngine, string>> = {};
        let first: string | undefined;
        for (const engine of (Object.keys(CSI_MODEL_FILES) as CsiEngine[]).filter((engine) => engines.includes(engine))) {
            const path = await this.host.chooseModelPath(engine, first?.replace(/\.[^.\\/]*$/, ''));
            if (!path) return { ok: false, message: `no se eligió dónde guardar el modelo de ${ENGINE_LABELS[engine]}.` };
            models[engine] = path;
            first ??= path;
        }
        return work(projectFolder(first) ?? '', models);
    }
    /** A single explicit step. Dependencies are consumed, never run implicitly. */
    public async run(id:JobId):Promise<boolean> {
        const document=this.host.document();
        const stage=STAGES.find(stage=>stage.job===id);
        const requirement=stage&&stageRequirement(document,stage);
        if(requirement){this.host.log('error',`${JOBS[id].label}: ${requirement}`);return false;}
        // A missing input is the engineer's to provide: said before asking the backend anything.
        const missing = JOBS[id].requirements(document.settings);
        if (missing.length) {
            this.host.log('error', `${JOBS[id].label}: falta ${missingText(missing)}.`);
            this.host.requireInput?.(missing[0]!);
            return false;
        }
        for(const upstream of jobUpstream(document.settings,id)){
            if(!isJobCurrent(document,upstream)){
                this.host.log('error',`${JOBS[id].label}: primero ejecuta ${JOBS[upstream].label}.`);return false;
            }
            if(!await this.heldInMemory(upstream,document)){
                this.host.invalidate?.(upstream);
                this.host.log('error',`${JOBS[upstream].label}: el resultado de sesión ya no está disponible. Ejecuta nuevamente ese paso y continúa en orden.`);
                return false;
            }
        }
        return this.execute(id);
    }
    /** Every automatic job in order; stops at the first failure, and at the first non-conforming step in strict mode. */
    public async runFlow(): Promise<boolean> {
        let finished = 0;
        for (const [position, id] of FLOW_ORDER.entries()) {
            if (!this.pendingInFlow(id))
                continue;
            this.host.flowStep?.(id, finished + 1, finished + FLOW_ORDER.slice(position).filter((later) => this.pendingInFlow(later)).length);
            if (!await this.run(id))
                return false;
            finished++;
            const stage=STAGES.find(stage=>stage.job===id);
            if(stage&&!stageAllowsNext(this.host.document(),stageStatus(this.host.document(),stage)))return false;
        }
        this.host.log('info', 'Flujo completo terminado.');
        return true;
    }
    private pendingInFlow(id: JobId): boolean {
        const document = this.host.document();
        // A stage of a module the project does not use is not part of its flow.
        const owner = STAGES.find(stage => stage.job === id);
        return !isJobCurrent(document, id) && (!owner || projectStages(document.settings).includes(owner));
    }
    /** The prepared model and the solved analysis live in the backend and do not survive a restart. */
    private async heldInMemory(id: JobId, document: ProjectDocument): Promise<boolean> {
        try {
            if(id==='metering')return await this.gateway.isBuildingLoadsAvailable({input:toBuildingProjectSettings(document.settings).building,geometry:effectiveGeometry(document.settings),...(document.jobs.metering?.data.preparedLoadsId?{preparationId:document.jobs.metering.data.preparedLoadsId}:{})});
            if (id === 'model')
                return await this.gateway.isStructuralModelAvailable(structuralModelReference(document));
            if (id === 'analysis')
                return await this.gateway.isAnalysisAvailable(document.jobs.analysis!.data.analysisId);
            return true;
        }
        catch {
            return false;
        }
    }
    private async execute<K extends JobId>(id: K): Promise<boolean> {
        const spec = JOBS[id];
        const runner = this.runners[id] as Runner<K> | undefined;
        const document = this.host.document();
        if (!runner) {
            this.host.log('error', `${spec.label}: se ejecuta desde su ventana.`);
            return false;
        }
        const inputs = Object.fromEntries(spec.inputs.map((section) => [section, document.revisions[section]]));
        const upstream = Object.fromEntries(jobUpstream(document.settings,id).map((job) => [job, document.jobs[job]?.runId]));
        this.host.invalidate?.(id);
        this.host.log('info', `${spec.label}: inicio.`);
        let response: Response<JobData[K]>;
        try {
            response = await runner(document);
        }
        catch (error) {
            response = { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
        if (!response.ok) {
            this.host.log('error', `${spec.label}: ${response.message}`);
            return false;
        }
        const finishedAt = this.now();
        this.host.commit(id, { runId: `${id}-${finishedAt.getTime()}-${++this.sequence}`, finishedAt: finishedAt.toISOString(), inputs, upstream, data: response.data });
        for (const warning of warningsOf(response.data))
            this.host.log('warning', warning);
        this.host.log('info', `${spec.label}: terminado.`);
        return true;
    }
}
function warningsOf(data: unknown): readonly string[] {
    const warnings = (data as {
        warnings?: unknown;
    }).warnings;
    return Array.isArray(warnings) ? warnings.filter((item): item is string => typeof item === 'string') : [];
}
