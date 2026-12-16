import type {MasonryUnitMaterial} from '../e070/edition-2006/Materials.js';
/** E.070:2006, 24.7. Dimensionless multipliers: input and output share any consistent stress unit. */
const elasticFactors:Readonly<Record<MasonryUnitMaterial,number>>={clay:500,calciumSilicate:600,concrete:700};
export function masonryElasticModuli(material:MasonryUnitMaterial,compressiveStrength:number):{elasticModulus:number;shearModulus:number}{
 const elasticModulus=elasticFactors[material]*compressiveStrength;
 return {elasticModulus,shearModulus:.4*elasticModulus};
}
