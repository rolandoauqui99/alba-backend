import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';

import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import { StructuralEngineComparator, type StructuralComparisonOptions } from '@app-alba/structural-core/comparison/StructuralEngineComparator';
import type {
  SpatialStaticAnalysisResult,
  SpatialStructuralModel,
  StructuralEngineComparison,
} from '@app-alba/structural-core/domain/types';
import {
  AutoCadSpatialModelSource,
  type AutoCadStructuralCoverage,
  type AutoCadSpatialModelSourceInput,
} from '../sources/AutoCadSpatialModelSource.js';
import type { SpatialStructuralAnalysisStrategy } from '@app-alba/structural-core/strategies/SpatialStructuralAnalysisStrategy';

export interface DualEngineStructuralAnalysisResult {
  model: SpatialStructuralModel;
  openSees: SpatialStaticAnalysisResult;
  etabs: SpatialStaticAnalysisResult;
  comparison: StructuralEngineComparison;
  warnings: readonly string[];
  coverage: AutoCadStructuralCoverage;
}

/** Orchestrates CAD extraction and identical-model execution in both solvers. */
export class AutoCadDualEngineAnalysisService {
  public constructor(
    private readonly openSees: SpatialStructuralAnalysisStrategy,
    private readonly etabs: SpatialStructuralAnalysisStrategy,
    private readonly assembler = new SpatialWideColumnModelAssembler(),
    private readonly comparator = new StructuralEngineComparator(),
  ) {
    if (openSees.engine !== 'opensees' || etabs.engine !== 'etabs') {
      throw new Error('AutoCadDualEngineAnalysisService requires OpenSees first and ETABS second.');
    }
  }

  public async analyze(
    query: CadGeometry,
    source: AutoCadSpatialModelSourceInput,
    comparisonOptions: StructuralComparisonOptions = {},
  ): Promise<DualEngineStructuralAnalysisResult> {
    const loaded = await AutoCadSpatialModelSource.load(query, source);
    const model = this.assembler.assemble(loaded.input);
    const [openSees, etabs] = await Promise.all([
      this.openSees.analyze(model),
      this.etabs.analyze(model),
    ]);
    return {
      model,
      openSees,
      etabs,
      comparison: this.comparator.compare(openSees, etabs, comparisonOptions),
      warnings: loaded.warnings,
      coverage: loaded.coverage,
    };
  }
}
