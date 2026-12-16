import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CsiWallForcesReport } from '../dist/results/CsiWallForcesReport.js';
import { exportProjectWorkbook } from '../dist/results/ProjectWorkbookExporter.js';

for(const engine of ['etabs','sap2000'])test(`${engine} dominant forces envelope every case independently, retain missing stories and group Excel headers`,async()=>{
 const action=(wallId,levelId,direction,shear,moment)=>({wallId,levelId,direction,shear,moment,axial:0,station:'bottom'});
 const input={engine,cases:[
  {caseId:'SX',converged:true,wallActions:[action('M10X','N2','x',2,-8),action('M2X','N1','x',-9,3),action('M1Y','N1','y',4,5)]},
  {caseId:'SY_ACC_POS',converged:true,wallActions:[action('M2X','N1','x',4,-12),action('M1Y','N1','y',-11,-2)]},
  {caseId:'failed',converged:false,wallActions:[action('M2X','N1','x',999,999)]},
 ]};
 const original=structuredClone(input),tables=new CsiWallForcesReport().tables(input,{force:'tf',moment:'tf-m'});
 assert.deepEqual(tables[0].rows,[['Muro','N1_Ve_tf','N1_Me_tf-m','N2_Ve_tf','N2_Me_tf-m'],['M2X',9,12,'',''],['M10X','','',2,8]]);
 assert.deepEqual(tables[1].rows,[['Muro','N1_Ve_tf','N1_Me_tf-m'],['M1Y',11,5]]);
 assert.deepEqual(input,original);
 const directory=await mkdtemp(join(tmpdir(),'alba-etabs-forces-'));
 try{
  const path=join(directory,'resultados.xlsx');
  await exportProjectWorkbook({filePath:path,id:'ALBA',summary:[['estado'],['Analisis']],reports:new Map(tables.map(table=>[join(directory,engine,table.file),table.rows])),detailDirectories:{[engine]:join(directory,engine)}});
  const book=new ExcelJS.Workbook();await book.xlsx.readFile(path);
  const sheet=book.getWorksheet(`${engine.toUpperCase()} Muros X Ve Me`);
  assert.equal(sheet.getCell('B1').value,'N1');
  assert.equal(sheet.getCell('C1').master.address,'B1');
  assert.equal(sheet.getCell('A2').master.address,'A1');
  assert.equal(sheet.getCell('B2').value,'Ve (tf)');
  assert.equal(sheet.getCell('C2').value,'Me (tf-m)');
  assert.equal(sheet.getCell('A3').value,'M2X');
  assert.equal(sheet.getCell('B3').value,9);
  assert.equal(sheet.getCell('C3').value,12);
  assert.equal(sheet.views[0].ySplit,2);
  assert.equal(book.getWorksheet(`${engine.toUpperCase()} Muros Y Ve Me`).getCell('B3').value,11);
 }finally{await rm(directory,{recursive:true,force:true});}
});
