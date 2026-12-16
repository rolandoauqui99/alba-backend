import type {RuleResult} from '@app-alba/peru-rne';
export interface GlobalShearRow {id:string;engine:string;caseId:string;levelId:string;direction:'x'|'y';wallCount:number;moderateShear:number;capacity:number;demand:number;utilization:number;elastic:boolean;walls:readonly {wallId:string;capacity:number;alpha:number;gravity:number}[];result:RuleResult}
export interface GlobalShearResult {rows:readonly GlobalShearRow[];summary:readonly GlobalShearRow[]}
