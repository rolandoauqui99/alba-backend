import type { BuildingCenterOfMassResult } from '@app-alba/analysis-core';
import { compareMeteringSupports, weightComponentNames, type MeteringSupport } from '@app-alba/structural-core/metering/WallWeightAggregation';
import { StructuralModelUnits } from '@app-alba/structural-core/units/StructuralModelUnits';

/** One row per calculated contribution; owner grouping never relocates its centroid. */
export class MassContributionReport {
  rows(mass: BuildingCenterOfMassResult, supports: readonly MeteringSupport[], origin: {x:number;y:number}, units: StructuralModelUnits): (string|number)[][] {
    const owners=new Map(supports.map(support=>[support.handle,support]));
    const {force:F,length:L,moment:M}=units.labels;
    return [['nivel','categoria','muro','partida','aporte',`peso_${F}`,`xcm_${L}`,`ycm_${L}`,`peso_x_${M}`,`peso_y_${M}`],
      ...mass.levels.flatMap(level=>level.result.contributions.map((item,index)=>{
        const owner=owners.get(item.sourceHandle);
        if(!owner)throw new Error(`No existe el muro propietario del aporte ${item.sourceTag??item.sourceHandle}.`);
        return {item,owner,index};
      }).filter(({item})=>item.weight!==0)
        .sort((a,b)=>compareMeteringSupports(a.owner,b.owner)||a.index-b.index)
        .map(({item,owner,index})=>{
          const x=item.centroid.x-origin.x,y=item.centroid.y-origin.y;
          return [level.id,owner.category,owner.tag,item.itemName??weightComponentNames[item.kind],index+1,
            units.fromForce(item.weight),units.fromLength(x),units.fromLength(y),
            units.fromMoment(item.weight*x),units.fromMoment(item.weight*y)];
        }))];
  }
}
