import { type CadDrawing } from '@app-alba/autocad-client';
import { WallFusionDrawer } from '@app-alba/autocad-client/analysis';
import type { AutoCadSpatialModelLoadResult } from '../sources/AutoCadSpatialModelSource.js';
import type { ProjectModelOptions } from '../workflows/ProjectAnalysisOptions.js';
import { projectSectionSheets } from './ProjectSectionSheets.js';
import { SectionSheetDrawer } from './SectionSheetDrawer.js';

/** Project adapter that draws the sections in the CAD document. */
export class ProjectSectionDrawingService {
  async draw(cad:CadDrawing,options:ProjectModelOptions,source:AutoCadSpatialModelLoadResult){
    const settings=options.drawings.sections;
    if(!settings.enabled)return;
    if((settings.presentation??'plan')==='plan'){
      await WallFusionDrawer.draw(cad,source.sectionResults.x,settings.x);
      await WallFusionDrawer.draw(cad,source.sectionResults.y,settings.y);
      return;
    }
    if(settings.presentation!=='sheets')throw new Error('Presentacion de secciones invalida.');
    await new SectionSheetDrawer().draw(cad,projectSectionSheets(options,source),settings);
  }
}
