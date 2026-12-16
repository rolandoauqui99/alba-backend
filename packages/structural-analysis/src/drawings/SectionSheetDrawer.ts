import { Layer } from '@app-alba/layers';
import type { CadDrawing } from '@app-alba/autocad-client';
import type { DrawFusionOptions } from '@app-alba/autocad-client/analysis';
import type { SectionSheetLayoutPlanner } from './SectionSheetLayoutPlanner.js';

/** AutoCAD rendering adapter for a previously prepared sheet. */
export class SectionSheetDrawer {
  async draw(cad:CadDrawing,sheets:ReturnType<SectionSheetLayoutPlanner['plan']>,styles:{x:DrawFusionOptions;y:DrawFusionOptions}) {
    for(const sheet of sheets){
      const style=styles[sheet.direction],layer=Layer.name(style.layer);
      await cad.createLayer(layer,Layer.color(style.layer,style.color??style.layerColorIndex??7));
      await cad.createLayer(`${layer}_ROTULOS`,7);
      await cad.createLayer(`${layer}_EJES`,8);
      await cad.createLayer(`${layer}_LAMINA`,8);
      for(const item of sheet.primitives){
        const target=item.role==='outline'?layer:item.role==='axes'?`${layer}_EJES`:item.role==='frame'?`${layer}_LAMINA`:`${layer}_ROTULOS`;
        if(item.kind==='text')await cad.text(item.point,item.height,item.text,{layer:target});
        else await cad.polyline(item.points,item.closed,{layer:target});
      }
    }
  }
}
