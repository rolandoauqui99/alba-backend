import {withinMaximum} from '../../numeric/limits.js';
export interface LocalShearInput {material:'clay'|'concrete'|'calciumSilicate';shearStrength:number;length:number;thickness:number;gravity:number;shear:number;moment:number}
/** E.070:2006 26.2–26.3. Consistent force/length numbers; no conversions. */
export class E070LocalShearMath {
 evaluate(i:LocalShearInput){
  for(const value of [i.shearStrength,i.length,i.thickness])if(!Number.isFinite(value)||value<=0)throw new Error('Positive strength and physical dimensions are required');
  if(!['clay','concrete','calciumSilicate'].includes(i.material))throw new Error('Unsupported masonry material');
  if(!Number.isFinite(i.gravity)||i.gravity<0||!Number.isFinite(i.shear)||!Number.isFinite(i.moment))throw new Error('Invalid gravity or elastic actions');
  const shear=Math.abs(i.shear),moment=Math.abs(i.moment);
  // Limits of Ve*L/Me; a zero-demand 0/0 case uses the lower permitted resistance factor.
  const alpha=moment===0?(shear===0?1/3:1):Math.max(1/3,Math.min(1,shear*i.length/moment));
  const coefficient=i.material==='calciumSilicate'?0.35:0.5;
  const capacity=coefficient*i.shearStrength*alpha*i.thickness*i.length+0.23*i.gravity;
  const allowable=0.55*capacity;
  return {alpha,coefficient,capacity,allowable,demand:shear,utilization:shear/allowable,status:withinMaximum(shear,allowable)?'pass' as const:'fail' as const};
 }
}

