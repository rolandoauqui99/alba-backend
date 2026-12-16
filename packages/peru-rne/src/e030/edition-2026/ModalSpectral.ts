import {ModalSpectral,type ModalResponse} from '../../numeric/ModalSpectral.js';
import {units} from '@app-alba/engineering-units';
import {forceKNValue,type Measure} from '../../adapters/measurements.js';
export type {ModalResponse} from '../../numeric/ModalSpectral.js';
/** Historical API boundary: accelerations m/s² and forces kN, accepting explicit quantities. */
export class E030ModalSpectral2026 {
 private readonly numeric=new ModalSpectral(units.convert(1,'g','m/s2'));
 spectralAcceleration(z:number,u:number,c:number,s:number,r:number){return this.numeric.spectralAcceleration(z,u,c,s,r);}
 checkModalMassParticipation(ratio:number,modes:number){return this.numeric.checkModalMassParticipation(ratio,modes);}
 correlationCoefficient(wi:number,wj:number,damping=.05){return this.numeric.correlationCoefficient(wi,wj,damping);}
 completeQuadraticCombination(modes:readonly ModalResponse[],damping=.05){return this.numeric.completeQuadraticCombination(modes,damping);}
 alternativeCombination(responses:readonly number[]){return this.numeric.alternativeCombination(responses);}
 /** 28.1: each direction analysed with 100% of its earthquake and 30% of the perpendicular one at once. */
 get combinesDirections():boolean{return true;}
 /** 43: the square root of the sum of the squares of the two components. */
 directionalCombination(primary:number,perpendicular:number){return this.numeric.directionalCombination(primary,perpendicular);}
 minimumBaseShearScale(dynamic:Measure<'force'>,statical:Measure<'force'>,regular:boolean){return this.numeric.minimumBaseShearScale(forceKNValue(dynamic),forceKNValue(statical),regular);}
}
