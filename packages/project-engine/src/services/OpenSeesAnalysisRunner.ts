import type { SpatialStaticAnalysisResult, SpatialStructuralModel } from '@app-alba/structural-core';
import type { FloorMotionDefinition, FloorMotionHistory, LinearTimeHistoryDefinition, TimeHistoryRunResult } from '@app-alba/structural-core/domain/TimeHistory';
import type { PushoverDefinition, PushoverResult } from '@app-alba/structural-core/domain/Pushover';
import type { RuntimePaths } from './RuntimePaths.js';
import { NodeWorkerProcess, type WorkerProcess } from './NodeWorkerProcess.js';
const RESULT_MARKER = '__APP_ALBA_OPENSEES_RESULT__';
interface WorkerResponse<T> {
    ok: boolean;
    result?: T;
    message?: string;
}
/** How long each use may take: a time-history integrates every step of every record. */
const TIMEOUTS = { static: 120000, 'unit-loads': 120000, periods: 120000, 'time-history': 3600000, 'floor-motion': 600000, pushover: 3600000 } as const;
/** OpenSees protocol adapter; process lifecycle belongs to the injected transport. */
export class OpenSeesAnalysisRunner {
    constructor(private readonly paths: RuntimePaths, private readonly process: WorkerProcess = new NodeWorkerProcess()) { }
    async analyzeUnitLoads(model:SpatialStructuralModel):Promise<SpatialStaticAnalysisResult>{return this.execute(model,'unit-loads');}
    async analyze(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult> {
        return this.execute(model,'static');
    }
    /** Periods of the modes of the diaphragms, longest first. */
    async periods(model: SpatialStructuralModel): Promise<number[]> { return this.execute(model, 'periods'); }
    async timeHistory(model: SpatialStructuralModel, timeHistory: LinearTimeHistoryDefinition): Promise<TimeHistoryRunResult[]> { return this.execute(model, 'time-history', { timeHistory }); }
    async floorMotion(model: SpatialStructuralModel, floorMotion: FloorMotionDefinition): Promise<FloorMotionHistory> { return this.execute(model, 'floor-motion', { floorMotion }); }
    /** Each pushover in turn, on the same model. */
    async pushover(model: SpatialStructuralModel, pushover: readonly PushoverDefinition[]): Promise<PushoverResult[]> { return this.execute(model, 'pushover', { pushover }); }
    private async execute<T>(model:SpatialStructuralModel,purpose:keyof typeof TIMEOUTS,extra:object={}):Promise<T>{
        const output = await this.process.execute({
            executable: this.paths.nodeExecutable, script: this.paths.openSeesWorker,
            workingDirectory: this.paths.workingDirectory, timeoutMs: TIMEOUTS[purpose],
            input: JSON.stringify({ model, purpose, ...extra, ...(this.paths.openSeesBinding ? { bindingPath: this.paths.openSeesBinding } : {}) }),
        });
        const index = output.stdout.lastIndexOf(RESULT_MARKER);
        if (index < 0) {
            const detail = output.stderr.trim() || output.stdout.trim() || output.inputError || 'Sin diagnóstico del proceso.';
            throw new Error('OpenSees terminó sin resultados (código ' + (output.code ?? 'sin código') + (output.signal ? ', señal ' + output.signal : '') + '). ' + detail);
        }
        let response: WorkerResponse<T>;
        try {
            response = JSON.parse(output.stdout.slice(index + RESULT_MARKER.length).trim().split(/\r?\n/, 1)[0]!) as WorkerResponse<T>;
        }
        catch (error) {
            throw new Error('Respuesta inválida del proceso OpenSees: ' + (error instanceof Error ? error.message : String(error)));
        }
        if (output.code !== 0 || !response.ok || !response.result)
            throw new Error(response.message || output.stderr.trim() || 'OpenSees no devolvió resultados válidos.');
        if (output.inputError)
            throw new Error('No se pudo enviar el modelo completo a OpenSees: ' + output.inputError);
        return response.result;
    }
}
