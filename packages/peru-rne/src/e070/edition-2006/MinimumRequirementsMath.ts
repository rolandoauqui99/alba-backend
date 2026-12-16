/** E.070:2006 19.1.b and 19.2.b. Pure numbers, no unit conversion.
 * Use one length unit, its squared area unit and one force unit. Strength/stress must be force/area.
 */
import { meetsMinimum, withinMaximum } from '../../numeric/limits.js';

export class E070MinimumRequirementsMath {
 meetsMinimum(value:number,minimum:number):boolean{return meetsMinimum(value,minimum);}
 withinMaximum(value:number,maximum:number):boolean{return withinMaximum(value,maximum);}
 axialStress(deadLoad:number,liveLoad:number,length:number,thickness:number):number{for(const n of [deadLoad,liveLoad])if(!Number.isFinite(n)||n<0)throw new Error('Invalid service load');for(const n of [length,thickness])if(!Number.isFinite(n)||n<=0)throw new Error('Invalid physical dimension');return (deadLoad+liveLoad)/(length*thickness);}
 allowableAxialStress(fm:number,clearHeight:number,thickness:number):number{for(const n of [fm,clearHeight,thickness])if(!Number.isFinite(n)||n<=0)throw new Error('Strength and physical dimensions must be positive');return Math.min(.2*fm*(1-(clearHeight/(35*thickness))**2),.15*fm);}
 requiredWallDensity(zoneFactor:number,useFactor:number,soilFactor:number,stories:number):number{if(!Number.isInteger(stories)||stories<1||[zoneFactor,useFactor,soilFactor].some(n=>!Number.isFinite(n)||n<=0))throw new Error('Invalid density factors');return zoneFactor*useFactor*soilFactor*stories/56;}
 providedWallDensity(walls:readonly {length:number;thickness:number}[],floorArea:number):number{if(!Number.isFinite(floorArea)||floorArea<=0)throw new Error('Invalid floor area');return walls.reduce((sum,w)=>{if(!Number.isFinite(w.length)||!Number.isFinite(w.thickness)||w.length<=0||w.thickness<=0)throw new Error('Invalid wall dimensions');return sum+w.length*w.thickness;},0)/floorArea;}
}
