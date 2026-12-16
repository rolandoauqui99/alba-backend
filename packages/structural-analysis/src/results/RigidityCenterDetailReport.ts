import { compareWallTags } from '@app-alba/analysis-core';
import type { CenterOfRigidityResult } from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import { StructuralModelUnits } from '@app-alba/structural-core/units/StructuralModelUnits';

/** Evidence for the selected CR method, in the same plan reference as CM. */
export class RigidityCenterDetailReport {
  /** Condensed stiffness at the unit-load reference; not a sum of individual wall stiffnesses. */
  stiffnessRows(rigidity:CenterOfRigidityResult,units:StructuralModelUnits):(string|number)[][] {
    const F=units.forceUnit,L=units.lengthUnit;
    return [['nivel','fuerza','desplazamiento','K','unidad'],...rigidity.levels.flatMap(level=>
      level.stiffnessMatrix!.flatMap((row,i)=>row.map((value,j)=>{
        const lengthPower=(i===2?1:0)-(j===2?0:1);
        return [level.levelId,['Fx','Fy','Mz'][i]!,['Ux','Uy','Rz'][j]!,
          units.fromQuantity(value,1,lengthPower),lengthPower===-1?`${F}/${L}`:lengthPower===1?`${F}*${L}`:F];
      })))];
  }
  rows(rigidity: CenterOfRigidityResult, units: StructuralModelUnits, origin: {x:number;y:number}): (string|number)[][] {
    const F=units.forceUnit,L=units.lengthUnit;
    if(rigidity.method==='unit-loads') return [
      ['nivel',`xref_${L}`,`yref_${L}`,`Rzx_1/${F}`,`Rzy_1/${F}`,`Rzz_1/(${F}*${L})`,`xcr_${L}`,`ycr_${L}`],
      ...rigidity.levels.map(level=>[level.levelId,
        units.fromLength(level.reference!.x-origin.x),units.fromLength(level.reference!.y-origin.y),
        units.fromQuantity(level.flexibility![2]![0]!,-1,0),units.fromQuantity(level.flexibility![2]![1]!,-1,0),
        units.fromQuantity(level.flexibility![2]![2]!,-1,-1),
        units.fromLength(level.centerOfRigidity.x-origin.x),units.fromLength(level.centerOfRigidity.y-origin.y)]),
    ];
    const levels=new Map(rigidity.levels.map((level,index)=>[level.levelId,index]));
    return [['nivel','categoria','muro',`Kx_${F}/${L}`,`Ky_${F}/${L}`,`xc_${L}`,`yc_${L}`,`Kx_y_${F}`,`Ky_x_${F}`],
      ...[...rigidity.walls].sort((a,b)=>levels.get(a.levelId)!-levels.get(b.levelId)!||a.direction.localeCompare(b.direction)||compareWallTags(a.wallId,b.wallId))
        .map(wall=>{
          const x=wall.x-origin.x,y=wall.y-origin.y;
          const kx=wall.direction==='x'?wall.stiffness:0,ky=wall.direction==='y'?wall.stiffness:0;
          return [wall.levelId,wall.direction==='x'?'Muros X':'Muros Y',wall.wallId,
            units.fromQuantity(kx,1,-1),units.fromQuantity(ky,1,-1),units.fromLength(x),units.fromLength(y),
            units.fromForce(kx*y),units.fromForce(ky*x)];
        })];
  }
}
