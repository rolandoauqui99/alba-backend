import {meetsMinimum} from '../../numeric/limits.js';
/** E.070:2006 §§22 and 26.4. Consistent numerical force values; no unit conversion. */
export class E070GlobalShearMath {
 severeFromModerate(shear:number):number {
  if(!Number.isFinite(shear)||shear<0)throw new Error('Invalid moderate story shear');
  return 2*shear;
 }
 evaluate(capacity:number,severeShear:number){
  if(!Number.isFinite(capacity)||capacity<=0||!Number.isFinite(severeShear)||severeShear<0)throw new Error('Invalid global shear resistance or demand');
  return {capacity,demand:severeShear,utilization:severeShear/capacity,status:meetsMinimum(capacity,severeShear)?'pass' as const:'fail' as const,elastic:meetsMinimum(capacity,3*severeShear)};
 }
}
