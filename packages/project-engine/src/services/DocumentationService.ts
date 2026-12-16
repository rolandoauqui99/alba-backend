import { ProjectAnalysisWorkflow, buildingProjectOptions } from '@app-alba/structural-analysis/project';
import type { DocumentationRequest, DocumentationResult } from '../shared/contracts.js';
import type { GeometrySession } from './GeometrySession.js';
import { flattenFiles } from './ProjectAnalysisSummary.js';
import type { ProgressSink, SolvedAnalysisProvider } from './StructuralAnalysisService.js';

/** Publishes a finished analysis: reports, Word and AutoCAD drawings. It never runs an engine. */
export class DocumentationService {
  private readonly geometry: GeometrySession;
  private readonly analyses: SolvedAnalysisProvider;

  public constructor(geometry: GeometrySession, analyses: SolvedAnalysisProvider) {
    this.geometry = geometry;
    this.analyses = analyses;
  }

  public async generate(request: DocumentationRequest, progress: ProgressSink): Promise<DocumentationResult> {
    const { query, computed, solution } = this.analyses.require(request.analysisId);
    // Units and documents come from the current settings; they do not change the solution.
    const options = buildingProjectOptions(request.settings);
    const publish = (drawing: Parameters<typeof ProjectAnalysisWorkflow.exportResults>[1]) =>
      ProjectAnalysisWorkflow.exportResults(query, drawing, computed, solution, options, request.selection, progress);
    // AutoCAD is needed only to draw; tables and documents are written from the frozen geometry.
    const report = options.drawings.sections.enabled || options.drawings.tributary.enabled
      ? await this.geometry(({ drawing }) => publish(drawing))
      : await publish(undefined);
    return { files: flattenFiles(report.files), warnings: [...new Set(report.warnings)] };
  }
}
