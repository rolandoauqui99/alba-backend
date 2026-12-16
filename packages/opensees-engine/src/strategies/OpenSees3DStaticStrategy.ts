import {
  OpenSeesNativeSession,
  type OpenSeesNativeSessionOptions,
} from 'opensees-ts';
import type {
  SpatialStaticAnalysisResult,
  SpatialStaticCaseResult,
  SpatialStructuralModel,
} from '@app-alba/structural-core/domain/types';
import type { SpatialStructuralAnalysisStrategy } from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';
import {recoverStaticCase} from './OpenSeesStaticRecovery.js';
import { OpenSeesModalSpectralAnalysis } from '../seismic/e030/OpenSeesModalSpectralAnalysis.js';
import { assembleCase, buildArtifact, type OpenSees3DStaticArtifact } from './OpenSees3DModelAssembly.js';

export type { OpenSees3DStaticArtifact } from './OpenSees3DModelAssembly.js';

export class OpenSees3DStaticStrategy implements SpatialStructuralAnalysisStrategy {
  public readonly engine = 'opensees' as const;

  public constructor(private readonly options: OpenSeesNativeSessionOptions = {}) { }

  public build(model: SpatialStructuralModel, caseId: string): OpenSees3DStaticArtifact {
    return buildArtifact(model, caseId);
  }

  public async analyze(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult> {
    const cases: SpatialStaticCaseResult[] = [];
    const diagnostics: string[] = [];

    // Every static case, and the response spectrum ones where there are: all of them in one run.
    cases.push(...this.solveCases(model, model.loadCaseIds, diagnostics));
    const modal = model.modalSpectral
      ? await new OpenSeesModalSpectralAnalysis(this.options, solved => this.analyze(solved)).analyze(model, model.modalSpectral) : undefined;
    return { engine: this.engine, modelId: model.id, cases, diagnostics, ...(modal ? { modal } : {}) };
  }

  /**
   * The cases solved with their own loads, all in one session: the model built and its stiffness factored once, then
   * each case its load pattern, its solution and its results, and the domain back to rest for the next.
   */
  private solveCases(model: SpatialStructuralModel, caseIds: readonly string[], diagnostics: string[]): SpatialStaticCaseResult[] {
    if (!caseIds.length) return [];
    const artifact = this.build(model, caseIds[0]!);
    const session = new OpenSeesNativeSession(this.options);
    try {
      assembleCase(session, model, artifact, false);
      // Linear and elastic: the same stiffness for every case, factored for the first one only.
      session.ops.algorithm('Linear', false, false, true);
      return caseIds.map((caseId, index) => {
        const tag = index + 1, own = { ...artifact, caseId };
        session.ops.timeSeries('Linear', tag);
        session.ops.pattern('Plain', tag, tag);
        session.ops.loads(model.loads.filter(item => item.caseId === caseId).map(load => [own.nodeTags.get(load.nodeId)!, load.fx, load.fy, 0, 0, 0, load.mz]));
        const status = session.query.analyze(1);
        const result = recoverStaticCase(session, model, own, status);
        diagnostics.push(`${caseId}: native status=${status}, equilibrium=${result.equilibriumError}`);
        session.ops.remove('loadPattern', tag);
        session.ops.reset();
        return result;
      });
    } finally {
      session.close();
    }
  }
}
