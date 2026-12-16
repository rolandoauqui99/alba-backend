import * as R from '@rolandoauqui99/robot-ts';
import type {SpatialStructuralModel} from '@app-alba/structural-core/domain/types';

/** Nominal dimensions along the bar's local y and z axes, in metres. */
export interface RobotSectionGraphic {localY:number;localZ:number}

/** Adds a nominal rectangular symbol without recalculating transformed mechanical properties. */
export class RobotSectionGraphicWriter {
  resolve(model:SpatialStructuralModel,frameId:string):RobotSectionGraphic|undefined{
    const pier=model.wallPiers.find(p=>p.id===frameId);
    if(pier)return pier.direction==='x'
      ?{localY:pier.section.displayLength,localZ:pier.section.displayThickness}
      :{localY:pier.section.displayThickness,localZ:pier.section.displayLength};
    const beam=model.rigidArms.find(p=>p.id===frameId)??model.lintels.find(p=>p.id===frameId);
    if(beam)return {localY:beam.depth,localZ:beam.width};
    // A general section without physical dimensions remains a line rather than an invented solid.
    return undefined;
  }

  async apply(data:R.IRobotBarSectionData,graphic:RobotSectionGraphic):Promise<void>{
    if(![graphic.localY,graphic.localZ].every(v=>Number.isFinite(v)&&v>0))throw new Error('Invalid Robot section graphic dimensions');
    await data.set_ShapeType(R.IRobotBarSectionShapeType.I_BSST_RECT_FILLED);
    await data.SetValue(R.IRobotBarSectionDataValue.I_BSDV_BF,graphic.localY);
    await data.SetValue(R.IRobotBarSectionDataValue.I_BSDV_D,graphic.localZ);
    // Do not call CalcNonstdGeometry: graphic dimensions must not replace explicit A/As/I/J.
  }

  async show(project:R.IRobotProject):Promise<void>{
    const views=await project.ViewMngr;
    for(let i=1;i<=await views.ViewCount;i++){
      const view=await views.GetView(i),display=await view.ParamsDisplay;
      await display.Set(R.IRobotViewDisplayAttributes.I_VDA_SECTIONS_SHAPE,true);
      await display.Set(R.IRobotViewDisplayAttributes.I_VDA_SECTIONS_SURFACE,true);
      await display.Set(R.IRobotViewDisplayAttributes.I_VDA_ADVANCED_RIGID_LINK_SURFACE,false);
      await display.set_HiddenLines(R.IRobotViewHiddenLinesDisplayType.I_VHLDT_SHADING_EDGES);
      await view.Redraw(1);
    }
    await views.Refresh();
  }
}
