import test from 'node:test';
import assert from 'node:assert/strict';
import { MassContributionReport } from '../dist/results/MassContributionReport.js';
import { StructuralModelUnits } from '../dist/units/StructuralModelUnits.js';
import { csvTable, compactCsvRows } from '@app-alba/autocad-client/reports';

test('individual CM report retains coincident equal contributions and their actual centroid with a plan-local origin',()=>{
 const contribution={kind:'slab',sourceHandle:'A',sourceTag:'M1X',weight:9.80665,centroid:{x:12,y:23},planArea:1};
 const mass={levels:[{id:'N1',result:{contributions:[contribution,{...contribution},{...contribution,kind:'area-load',itemName:'Cielo raso',centroid:{x:14,y:26}}]}}]};
 const original=structuredClone(mass);
 const rows=new MassContributionReport().rows(mass,[{handle:'A',tag:'M1X',category:'Muros X'}],{x:10,y:20},new StructuralModelUnits({force:'tf',length:'m'}));
 assert.equal(rows.length,4);
 assert.deepEqual(rows[1].slice(5),[1,2,3,2,3]);
 assert.deepEqual(rows[2].slice(5),[1,2,3,2,3]);
 assert.notEqual(rows[1][4],rows[2][4]);
 assert.equal(compactCsvRows(rows).length,4);
 assert.match(csvTable(rows),/Cielo raso/);
 assert.deepEqual(rows[3].slice(5),[1,4,6,4,6]);
 assert.deepEqual(mass,original);
});
