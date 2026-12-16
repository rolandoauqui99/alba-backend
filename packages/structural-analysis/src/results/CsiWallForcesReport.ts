import { compareWallTags } from '@app-alba/analysis-core';
import { type ReportRows } from '@app-alba/reporting';
import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core/domain/types';

/** Elastic in-plane actions at each story's lower wall end; independent absolute envelopes. */
export class CsiWallForcesReport {
  tables(analysis: SpatialStaticAnalysisResult, labels: { force: string; moment: string }): { file: string; rows: ReportRows }[] {
    const cases = analysis.cases.filter(item => item.converged);
    return (['x', 'y'] as const).flatMap(direction => {
      const actions = cases.flatMap(item => item.wallActions).filter(item => item.direction === direction);
      if (!actions.length) return [];
      const levels = [...new Set(actions.map(item => item.levelId))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      const walls = [...new Set(actions.map(item => item.wallId))].sort(compareWallTags);
      const rows: ReportRows = [['Muro', ...levels.flatMap(level=>[`${level}_Ve_${labels.force}`,`${level}_Me_${labels.moment}`])],
        ...walls.map(wall=>[wall,...levels.flatMap<string|number>(level=>{
          const values=actions.filter(item=>item.wallId===wall&&item.levelId===level);
          return values.length ? [Math.max(...values.map(item=>Math.abs(item.shear))),Math.max(...values.map(item=>Math.abs(item.moment)))] : ['',''];
        })])];
      return [{file:`${direction==='x'?'11':'12'}-muros-${direction}-dominantes.csv`,rows}];
    });
  }
}

