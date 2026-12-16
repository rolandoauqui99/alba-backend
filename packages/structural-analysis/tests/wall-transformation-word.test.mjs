import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { WallFusionService } from '@app-alba/autocad-client/analysis';
import { WallTransformationReportData, WallTransformationWordExporter, defaultTransverseLengthLimiter } from '../dist/index.js';
import { WallTransformationFigureRenderer } from '@app-alba/report-word';
import { geometry } from '../../autocad-client/tests/fixtures/a99-section.mjs';
import { WideColumnSectionFactory, wallFrameSectionProperties } from '@app-alba/structural-core';
import { WallTransformationProjectReport } from '../dist/reports/wall-transformation/WallTransformationProjectReport.js';

export function reportFixture() {
 const g=geometry, args=[[g.main],g.transverse,g.cols,new Set(g.cols.map(c=>c.handle)),defaultTransverseLengthLimiter,g.factor,g.tolerance,.02];
 return { args, input: {projectId:'Prueba académica',results:WallFusionService.fuseAllWithEndSections(...args,true),
  tags:{A99:'M1Y'},materials:{masonryModulus:2500000,concreteModulus:2500000*g.factor},
  units:{length:'m',lengthScale:1,stress:'tf/m²',stressScale:1/9.80665}} };
}

test('optional trace retains the exact calculated geometry and actual transformation steps',()=>{
 const {args,input}=reportFixture();
 const without=WallFusionService.fuseAllWithEndSections(...args);
 assert.equal(without[0].trace,undefined);
 assert.deepEqual(input.results[0].polygons,without[0].polygons);
 const trace=input.results[0].trace;
 assert.equal(trace.columns.length,2);
 assert.ok(trace.effectiveContributions.length>0);
 assert.ok(trace.effectiveContributions.every(p=>p.usedLength>0 && p.usedLength<=p.boundedLength));
 assert.deepEqual(trace.finalSection,input.results[0].polygons);
 assert.ok(trace.columns.every(c=>c.factor===geometry.factor));
});

test('report validates selections, trace and output before exporting',()=>{
 const {input}=reportFixture(), data=new WallTransformationReportData();
 const options={enabled:true,filePath:join(tmpdir(),'wall.docx')};
 assert.throws(()=>data.prepare(input,{...options,filePath:'relative.docx'}),/absoluta/);
 assert.throws(()=>data.prepare(input,{...options,wallTags:['UNKNOWN']}),/no existe/);
 assert.throws(()=>data.prepare(input,{...options,decimals:9}),/decimales/);
 assert.throws(()=>data.prepare(input,{...options,includeFigures:'yes'}),/includeFigures/);
 const missing={...input,results:input.results.map(({trace,...result})=>result)};
 assert.throws(()=>data.prepare(missing,options),/registro/);
 const prepared=data.prepare(input,{...options,wallTags:['M1Y']});
 assert.equal(prepared.walls.length,1);
 assert.ok(prepared.walls[0].properties.A>0);
});

test('concise DOCX has editable values/equation and no images by default; no-clobber preserves existing report',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-word-'));
 try {
  const {input}=reportFixture(), exporter=new WallTransformationWordExporter();
  const options={enabled:true,filePath:join(directory,'secciones.docx'),author:'Autor & equipo',overwrite:false};
  const result=await exporter.export(input,options);
  assert.equal(result.wallCount,1);
  const bytes=await readFile(result.filePath),zip=await JSZip.loadAsync(bytes);
  const xml=await zip.file('word/document.xml').async('string');
  assert.match(xml,/Muro M1Y/);
  assert.doesNotMatch(xml,/<w:pStyle w:val="(?:Heading\d|Title|Subtitle)"|<w:outlineLvl/);
  assert.match(xml,/tf\/m²/);
  assert.match(xml,/<m:oMath>/);
  assert.match(xml,/Autor &amp; equipo/);
  assert.equal(Object.keys(zip.files).filter(p=>/^word\/media\//.test(p)).length,0);
  assert.match(xml,/Longitud no arriostrada/);
  assert.match(xml,/Longitud de aporte/);
  assert.match(xml,/AS2/);
  assert.match(xml,/AS3/);
  assert.match(xml,/I22/);
  assert.match(xml,/I33/);
  assert.match(xml,/n = /);
  assert.doesNotMatch(xml,/Columnas transformadas|Aeq nominal|L disp\.|L delim\.|>kx<|>ky<|>Lado<|>Inf\.<|>Sup\.<|>Izq\.<|>Der\.</);
  assert.doesNotMatch(xml,/Este informe documenta|bibliografía|planos de construcción|No se detectaron|No se incorporaron|Ω|MathIntegral/);
  await assert.rejects(exporter.export(input,options),/ya existe/);
  assert.deepEqual(await readFile(result.filePath),bytes);
  await exporter.export(input,{...options,overwrite:true,title:'Actualizado'});
  const updated=await JSZip.loadAsync(await readFile(result.filePath));
  assert.match(await updated.file('word/document.xml').async('string'),/Actualizado/);
 } finally {await rm(directory,{recursive:true,force:true});}
});

test('project Word reports use the exact CSI wall policy for X/Y and gross/effective shear',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-word-csi-'));
 try {
  const {input}=reportFixture(), result=input.results[0];
  for(const direction of ['x','y']) for(const mode of ['gross','effective']) {
   const wall={id:'M1Y',direction,sectionPolygon:result.polygons[0],physicalPolygon:result.reference.points,
    material:{id:'ALBA',elasticModulus:2500000,shearModulus:1000000}};
   const wallSections={inPlaneShearArea:mode,additional:{outOfPlaneShearArea:'none'}};
   const expected=wallFrameSectionProperties(new WideColumnSectionFactory().create(wall,direction),direction,.025,wallSections);
   const filePath=join(directory,`${direction}-${mode}.docx`);
   const project={id:input.projectId,reportUnits:{force:'tf',length:'m'},modeling:{wallSections},materials:{
    masonry:{elasticModulus:input.materials.masonryModulus},concrete:{elasticModulus:input.materials.concreteModulus}},
    documents:{wallTransformation:{enabled:true,filePath,decimals:6}}};
   await new WallTransformationProjectReport().export({getTagsByHandles:async()=>input.tags},project,
    {input:{walls:[wall],outOfPlaneStiffnessRatio:.025},sectionResults:{x:direction==='x'?[result]:[],y:direction==='y'?[result]:[]}});
   const zip=await JSZip.loadAsync(await readFile(filePath));
   const xml=await zip.file('word/document.xml').async('string');
   assert.match(xml,/Propiedades asignadas al modelo/);
   assert.equal((xml.match(/<m:f>/g)??[]).length,3); // Ec/Em and both transverse-rule fractions.
   const outsideEquations=xml.replace(/<m:oMath>[\s\S]*?<\/m:oMath>/g,'');
   assert.doesNotMatch(outsideEquations,/L = |n = | = min\(/);
   const lastTable=[...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].at(-1)[0];
   const rows=[...lastTable.matchAll(/<w:tr[\s\S]*?<\/w:tr>/g)].map(match=>[...match[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]));
   assert.deepEqual(rows[0],['A (m²)','AS2 (m²)','AS3 (m²)','I22 (m⁴)','I33 (m⁴)']);
   const format=v=>v!==0&&Math.abs(v)<1e-6?v.toExponential(6).replace('.',','):v.toLocaleString('es-PE',{minimumFractionDigits:6,maximumFractionDigits:6});
   assert.deepEqual(rows[1],[expected.area,expected.as2,expected.as3,expected.i22,expected.i33].map(format));
  }
 } finally { await rm(directory,{recursive:true,force:true}); }
});

test('default export never invokes the figure renderer',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-word-values-'));
 try{
  const {input}=reportFixture();
  const renderer={renderVector:()=>{throw new Error('Figures must be opt-in');}};
  const exporter=new WallTransformationWordExporter(new WallTransformationReportData(),renderer);
  await exporter.export(input,{enabled:true,filePath:join(directory,'valores.docx')});
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('optional figure is one large vector section, with high-resolution PNG fallback',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-word-vector-'));
 try{
  const {input}=reportFixture();
  const options={enabled:true,filePath:join(directory,'vector.docx'),includeFigures:true};
  const data=new WallTransformationReportData().prepare(input,options);
  const figure=await new WallTransformationFigureRenderer().renderVector(data.walls[0]);
  const metadata=await sharp(figure.png).metadata();
  assert.ok(metadata.width>=3600);
  assert.match(figure.svg.toString(),/>C<\/text>/);
  assert.doesNotMatch(figure.svg.toString(),/clipPath|Geometria original|Columnas equivalentes/);
  await new WallTransformationWordExporter().export(input,options);
  const zip=await JSZip.loadAsync(await readFile(options.filePath));
  const media=Object.keys(zip.files).filter(p=>/^word\/media\/.*\.(png|svg)$/.test(p));
  assert.equal(media.filter(p=>p.endsWith('.svg')).length,1);
  assert.equal(media.filter(p=>p.endsWith('.png')).length,1);
  const xml=await zip.file('word/document.xml').async('string');
  assert.match(xml,/cx="6400800"/); // 672px = 7in at 96dpi.
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('a small nonzero inertia remains visible instead of rounding to zero',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-word-precision-'));
 try{
  const {input}=reportFixture();
  const units={...input.units,length:'km',lengthScale:0.001};
  const filePath=join(directory,'precision.docx');
  await new WallTransformationWordExporter().export({...input,units},{enabled:true,filePath,decimals:3});
  const zip=await JSZip.loadAsync(await readFile(filePath));
  const xml=await zip.file('word/document.xml').async('string');
  assert.match(xml,/\d,\d{3}e-\d+/);
 }finally{await rm(directory,{recursive:true,force:true});}
});
