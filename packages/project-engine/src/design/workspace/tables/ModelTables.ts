import {rigidityTables} from './RigidityTables.js';
import type {TransformedSection} from '../../../shared/contracts.js';
import type {ResultTable} from './types.js';
import {prepareTable} from '../data-table/ui/prepareTable.js';
import {wallColumn,numericColumn,directionColumn} from './columns.js';
import {modelSections} from '../sectionResults.js';

export const modelTables: readonly ResultTable[] = [{id:'model-sections',label:'Secciones transformadas',available:jobs=>!!jobs.model,
  prepare:({jobs,format,pick})=>prepareTable<TransformedSection>({rows:modelSections(jobs),order:['id'],rowKey:row=>row.tag,
    ...pick<TransformedSection>(row=>({kind:'wall',id:row.tag})),columns:[
      wallColumn('id',row=>row.tag),directionColumn(row=>row.direction),
      numericColumn('area',`A (${format.unit('area')})`,row=>row.properties.area,format,'area',{significant:true}),
      numericColumn('a22',`A22 (${format.unit('area')})`,row=>row.properties.as2,format,'area',{significant:true}),
      numericColumn('a33',`A33 (${format.unit('area')})`,row=>row.properties.as3,format,'area',{significant:true}),
      numericColumn('i22',`I22 (${format.unit('inertia')})`,row=>row.properties.i22,format,'inertia',{significant:true}),
      numericColumn('i33',`I33 (${format.unit('inertia')})`,row=>row.properties.i33,format,'inertia',{significant:true}),
    ]})},...rigidityTables];
