import type {DesignUnitContext,DesignCalculationOutput} from '@app-alba/masonry-design-integration';
import {ConsistentUnitSystem} from '@app-alba/engineering-units';
/** Unit context declared to the confinement design engine; the engine itself is unit-agnostic. */
export const MASONRY_UI_UNITS={force:'N',length:'mm'} as const;
export const MASONRY_UI_SYSTEM=new ConsistentUnitSystem(MASONRY_UI_UNITS);
import type {CageSpecification,DesignConfiguration,DesignRequirements,DesignWorkflowResult,ReinforcementLayout,SectionCandidate,VerificationReport,WallDemandContext,DesignDemandSet} from '@rolandoauqui99/masonry-design';
import type {SpatialStaticAnalysisResult} from '@app-alba/structural-core';
import type {AnalysisImportContext} from '@app-alba/masonry-design-integration';
export type MasonryDesignRequest={mode:'automatic';units:DesignUnitContext;configuration:DesignConfiguration}|{mode:'requirements';units:DesignUnitContext;configuration:DesignConfiguration;section:SectionCandidate}|{mode:'verify';units:DesignUnitContext;configuration:DesignConfiguration;section:SectionCandidate;layout:ReinforcementLayout}|{mode:'cage';units:DesignUnitContext;configuration:DesignConfiguration;section:SectionCandidate;cage:CageSpecification};
export type MasonryDesignOutput=DesignCalculationOutput & {units:DesignUnitContext};
export type MasonryDesignResponse={ok:true;data:MasonryDesignOutput}|{ok:false;message:string};
/** Every element designed one after the other; each keeps its own outcome. */
export type MasonryBatchResponse={ok:true;data:readonly MasonryDesignResponse[]}|{ok:false;message:string};
export interface MasonryAnalysisSnapshot {result:SpatialStaticAnalysisResult;forceUnit:'kN';lengthUnit:'m';modelRevision:string;analysisRevision:string}
export interface MasonryImportRequest {targetUnits:DesignUnitContext;analysis:SpatialStaticAnalysisResult;configuration:DesignConfiguration;context:AnalysisImportContext;wallContext:WallDemandContext;firstLevelId:string;frameId:string;axis:'m3-v2'|'m2-v3';momentSign:1|-1}
export type MasonryImportResponse={ok:true;data:DesignDemandSet}|{ok:false;message:string};
