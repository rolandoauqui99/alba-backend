import test from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ReportSession,ReportTable,writeReportTable} from '../dist/index.js';

test('typed Excel-only collection needs no CSV intermediary and isolates concurrent sessions',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-typed-reports-'));
 try{
  const rows=[['muro','peso'],['001',1.23456789],['=M1',0]];
  const [excel,csv]=await Promise.all([
   ReportSession.capture(false,()=>writeReportTable(rows,{outputDirectory:directory,fileName:'excel.csv'})),
   ReportSession.capture(true,()=>writeReportTable([['estado'],['CSV']],{outputDirectory:directory,fileName:'actual.csv'})),
  ]);
  assert.deepEqual(excel.reports.get(excel.value),rows);
  assert.equal(excel.reports.size,1);assert.equal(csv.reports.size,1);
  await assert.rejects(access(excel.value),{code:'ENOENT'});
  assert.match(await readFile(csv.value,'utf8'),/CSV/);
  assert.equal(excel.reports.get(excel.value)[1][1],1.23456789);
  assert.equal(excel.reports.get(excel.value)[2][0],'=M1');
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('report data is immutable and rejects invalid tables before output',()=>{
 const rows=[['valor'],[3]],table=new ReportTable(rows);rows[1][0]=99;
 assert.equal(table.rows[1][0],3);
 assert.throws(()=>new ReportTable([['valor'],[NaN]]),/non-finite/);
 assert.throws(()=>new ReportTable([['a','b'],[1]]),/rectangular/);
});
