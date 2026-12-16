import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core';
import type { MasonryAnalysisSnapshot } from '../shared/masonry-contracts.js';

/** Latest structural results of the session, shared by analysis (writer) and design (reader). */
export class AnalysisResultStore {
  private snapshots: MasonryAnalysisSnapshot[] = [];

  public publish(modelRevision: string, results: readonly (SpatialStaticAnalysisResult | undefined)[]): void {
    const analysisRevision = new Date().toISOString();
    this.snapshots = results
      .filter((result): result is SpatialStaticAnalysisResult => !!result)
      .map((result) => ({ result, forceUnit: 'kN', lengthUnit: 'm', modelRevision, analysisRevision }));
  }

  public clear():void{this.snapshots=[];}

  public list(): MasonryAnalysisSnapshot[] {
    return [...this.snapshots];
  }
}
