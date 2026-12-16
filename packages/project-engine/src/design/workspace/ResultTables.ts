import {localShearTables} from './tables/ShearTables.js';
import type {JobRecords} from '../project/ProjectDocument.js';
import type {StageId} from '../project/stages.js';
import type {ResultTable} from './tables/types.js';
import {structuringTables,loadTables} from './tables/VerificationTables.js';
import {modelTables} from './tables/ModelTables.js';
import {seismicTables} from './tables/SeismicTables.js';
import {complementaryTables} from './tables/ComplementaryTables.js';
import {confinementTables,documentationTables,scheduleTables} from './tables/OtherTables.js';
export type {TableContext,ResultTable} from './tables/types.js';
/** Composition only: each category owns its definitions; the generic table/filter engine knows none of them. */
export const RESULT_TABLES:Readonly<Partial<Record<StageId,readonly ResultTable[]>>>={
  moderate:localShearTables,structuring:structuringTables,metering:loadTables.filter(table=>table.id==='weights'),loads:loadTables.filter(table=>table.id==='axial'),model:modelTables,seismic:seismicTables,confinement:[...confinementTables,...scheduleTables],complementary:complementaryTables,documentation:documentationTables,
};
export const availableTables=(stage:StageId,jobs:JobRecords):readonly ResultTable[]=>(RESULT_TABLES[stage]??[]).filter(table=>table.available(jobs));
