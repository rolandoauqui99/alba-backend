/** Keeps the earthquake-level base factor separate from the irregularity-adjusted divisor. */
export class SeismicReductionFactor {
  /** R = R·Ia·Ip of the masonry analysis, its R the one adopted for the earthquake level. */
  static resolve(options: {reductionFactor:number;irregularityHeightFactor?:number;irregularityPlanFactor?:number}) {
    const base=options.reductionFactor;
    if(!(base>0)||!Number.isFinite(base))throw new RangeError('R debe ser positivo.');
    const ia=options.irregularityHeightFactor??1,ip=options.irregularityPlanFactor??1;
    for(const [name,value] of [['Ia',ia],['Ip',ip]] as const){
      if(!Number.isFinite(value)||value<=0||value>1)throw new RangeError(`${name}: ingresa un factor mayor que 0 y menor o igual que 1.`);
    }
    return {baseReductionFactor:base,irregularityHeightFactor:ia,irregularityPlanFactor:ip,reductionFactor:base*ia*ip};
  }
  /** R = R0·Ia·Ip of a direction whose system is not E.070's masonry (E.030 22.1, Table 10). */
  static ofSystem(options:{r0:number;irregularityHeightFactor?:number;irregularityPlanFactor?:number}) {
    if(!(options.r0>0)||!Number.isFinite(options.r0))throw new RangeError('R0 debe ser positivo.');
    const ia=options.irregularityHeightFactor??1,ip=options.irregularityPlanFactor??1;
    for(const [name,value] of [['Ia',ia],['Ip',ip]] as const){
      if(!Number.isFinite(value)||value<=0||value>1)throw new RangeError(`${name}: ingresa un factor mayor que 0 y menor o igual que 1.`);
    }
    return {baseReductionFactor:options.r0,irregularityHeightFactor:ia,irregularityPlanFactor:ip,reductionFactor:options.r0*ia*ip};
  }
}
