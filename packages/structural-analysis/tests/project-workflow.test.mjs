import { everyLintel } from './lintel-depths.mjs';
import {CadGeometrySnapshot} from '../dist/project.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, access, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectAnalysisWorkflow, StaticSeismicLoadService } from '../dist/index.js';
import { project } from '../examples/project/project.ts';
import { wallSectionProperties } from '@app-alba/autocad-client/analysis';

const rect = (handle, x0, x1, y0, y1) => ({ handle, type: 'Polyline', closed: true,
  area: (x1 - x0) * (y1 - y0), length: 2 * (x1 - x0 + y1 - y0),
  points: [{ x: x0, y: y0, z: 0 }, { x: x1, y: y0, z: 0 }, { x: x1, y: y1, z: 0 }, { x: x0, y: y1, z: 0 }],
});

const readRows = async file => {
    const [header, ...lines] = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n');
    const keys = header.split(',');
    return lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [keys[i], value])));
  };

function cad() {
  const reads = new Map();
  const layers = {
    MUROS_X: [rect('XB', 0, 4, 0, 0.13), rect('XT', 0, 4, 2.87, 3)],
    MUROS_Y: [rect('YL', 0, 0.13, 0, 3), rect('YR', 3.87, 4, 0, 3), rect('YM', 1.8, 1.93, 1.5, 3)],
    DINTELES: [rect('D', 1.8, 1.93, 0.13, 1.5)],
    COLS: [rect('C1', 0, 0.13, 0, 0.13), rect('C2', 3.87, 4, 0, 0.13),
      rect('C3', 0, 0.13, 2.87, 3), rect('C4', 3.87, 4, 2.87, 3),
      rect('C5', 1.8, 1.93, 2.87, 3), rect('C6', 1.8, 1.93, 1.5, 1.63), rect('C7', 1.8, 1.93, 0, 0.13)],
  };
  // Separate copies keep the original tags. Only the selected plan may reach the workflow.
  for (const values of Object.values(layers)) values.push(...values.map(item => ({ ...item, handle: `${item.handle}_COPY`,
    points: item.points.map(point => ({ ...point, y: point.y + 10 })) })));
  return { reads, query: {
    getGeometryByLayer: async layer => { reads.set(layer, (reads.get(layer) ?? 0) + 1); return layers[layer] ?? []; },
    getTagsByHandles: async handles => Object.fromEntries(handles.map(handle => [handle, handle.replace('_COPY', '')])),
  } };
}

const config = outputDirectory => ({ ...project, reports: { format: 'csv' }, outputDirectory, intermediateDirectory: join(outputDirectory, 'intermedios'),
  documents: {},
  etabsReportsDirectory: join(outputDirectory, 'reportes-elegidos'),
  // The fixture explicitly exercises the 4 cases and two combinations of the engineer, independently of the user's selected mode.
  seismic: { ...project.seismic, zoneFactor:0.25, useFactor:1, soilFactor:1,
    torsion: { ...project.seismic.torsion, accidental:{enabled:true,ratio:0.05}, combinations: [
      { id: 'ENVOLVENTE_X', type: 'absolute', design: 'x', terms: [{ caseId: 'SX', factor: 1 }, { caseId: 'TX', factor: 1 }, { caseId: 'SY', factor: 0.3 }] },
      { id: 'ENVOLVENTE_Y', type: 'absolute', design: 'y', terms: [{ caseId: 'SY', factor: 1 }, { caseId: 'TY', factor: 1 }, { caseId: 'SX', factor: 0.3 }] }] } },
  metering: {...project.metering, areaWeights:[]},
  geometry: { ...project.geometry, planBounds: { minX: -1, minY: -1, maxX: 5, maxY: 4 }, lintel: { depths: everyLintel(0.3) },
    layers: {wallsX:{name:'MUROS_X'},wallsY:{name:'MUROS_Y'},lintels:{name:'DINTELES'},columns:{name:'COLS'}},
    slab:{type:'bidirectional',thickness:0.2},
    levels: [1, 2, 3, 4].map(i => ({ id: `N${i}`, wallHeight: 2.8 })),
    baseElevation: 7, placement: { origin: { x: 0, y: 0, z: 2 } } },
  drawings: { sections: { ...project.drawings.sections, enabled: false }, tributary: { ...project.drawings.tributary, enabled: false } },
});

test('tributary plan copies respect project units and exclude other plans outside the selected bounds',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-tributary-plan-'));
 try{
  const options=config(directory),original=cad().query,polylines=[];
  options.geometry={...options.geometry,drawingLengthUnit:'cm'};
  options.drawings.tributary={enabled:true,options:{position:{offsetX:10,offsetY:20},boundary:{enabled:false},
   plan:{enabled:true,layers:[{name:'MUROS_X'},{name:'DINTELES'}]}}};
  const query={...original,getGeometryByLayer:async layer=>(await original.getGeometryByLayer(layer)).map(g=>({...g,
   length:g.length*100,area:g.area*10000,points:g.points.map(p=>({...p,x:p.x*100,y:p.y*100}))}))};
  const drawing={createLayer:async()=>{},polyline:async(points,closed,style)=>polylines.push({points,closed,style})};
  await ProjectAnalysisWorkflow.prepareReports(query,drawing,options,{sections:false,tributary:true,metering:false});
  assert.equal(polylines.length,3);
  assert.deepEqual(new Set(polylines.map(p=>p.style.layer)),new Set(['MUROS_X','DINTELES']));
  assert.ok(polylines.every(p=>Object.keys(p.style).length===1));
  assert.ok(polylines.every(p=>p.closed));
  assert.ok(polylines.flatMap(p=>p.points).every(p=>p.x>=10&&p.x<=14&&p.y>=20&&p.y<=23));
  assert.deepEqual(polylines[0].points[0],{x:10,y:20,z:0});
 }finally{await rm(directory,{recursive:true,force:true});}
});

function strategy(incomplete = false) {
  return { engine: 'etabs', analyze: async model => ({ engine: 'etabs', modelId: model.id, diagnostics: [],
    cases: model.loadCaseIds.map(caseId => ({ caseId, converged: true, equilibriumError: 0, levels: [],
      appliedResultant: { fx: 0, fy: 0, mz: 0 }, baseReaction: { fx: 0, fy: 0, mz: 0 },
      wallActions: (incomplete ? model.wallPiers.slice(1) : model.wallPiers).map(wall => ({ wallId: wall.wallId,
        levelId: wall.levelId, direction: wall.direction, shear: 9.80665, moment: 19.6133, axial: 0, station: 'bottom' })),
    })),
  }) };
}

test('section sheets draw in sections-only preparation without building a solver or reading loads',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-sheets-'));
 try{
  const options=config(directory),texts=[],outlines=[];
  options.drawings.sections={...options.drawings.sections,enabled:true,presentation:'sheets'};
  Object.defineProperty(options,'seismic',{get(){throw new Error('No seismic inputs');}});
  Object.defineProperty(options,'metering',{get(){throw new Error('No metering inputs');}});
  const drawing={createLayer:async()=>{},text:async(point,height,text)=>texts.push(text),polyline:async(points,closed,style)=>outlines.push(style.layer)};
  await ProjectAnalysisWorkflow.prepareReports(cad().query,drawing,options,{sections:true,tributary:false,metering:false});
  assert.equal(texts.filter(t=>t.startsWith('MURO ')).length,5);
  assert.equal(texts.filter(t=>t.startsWith('SECCIONES TRANSFORMADAS')).length,2);
  assert.equal(texts.filter(t=>t.startsWith('AS2')).length,2);
  assert.equal(texts.filter(t=>t.startsWith('AS3')).length,3);
  assert.ok(outlines.some(layer=>layer.endsWith('_EJES')));
  assert.equal(texts.some(t=>t.startsWith('Lt = ')),false);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('Word uses its explicit path alongside Excel with sections only and without a solver', async () => {
 const directory=await mkdtemp(join(tmpdir(),'alba-word-workflow-'));
 try {
  const options=config(directory);
  options.reports={format:'xlsx',excelFilePath:join(directory,'resultados.xlsx')};
  options.documents={wallTransformation:{enabled:true,filePath:join(directory,'elegido','procedimiento.docx'),wallTags:['XB']}};
  Object.defineProperty(options,'seismic',{get(){throw new Error('No seismic inputs');}});
  Object.defineProperty(options,'metering',{get(){throw new Error('No metering inputs');}});
  const result=await ProjectAnalysisWorkflow.prepareReports(cad().query,{},options,{sections:true,tributary:false,metering:false});
  assert.equal(result.files.transformationWord,options.documents.wallTransformation.filePath);
  assert.ok((await readFile(result.files.transformationWord)).length>1000);
  assert.deepEqual(Object.keys(result.files).sort(),['transformationWord','workbook']);
  await assert.rejects(ProjectAnalysisWorkflow.prepareReports(cad().query,{},options,{sections:false,tributary:true,metering:false}),/requiere activar Secciones/);
 } finally {await rm(directory,{recursive:true,force:true});}
});

test('project preparation exports independent service metering and first-storey axial checks in the selected directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-project-axial-'));
  try {
    const options = config(directory);
    options.metering = { ...options.metering, axial: { enabled: true, fm: 6000, roofAreaWeights: [] },
      roof: { ...options.metering.roof, parapets: [{ name: 'P1', wallTag: 'XB', length: 2, height: 0.5, thickness: 0.13 }] } };
    const p = await ProjectAnalysisWorkflow.prepare(cad().query, {}, options);
    assert.ok(p.audit.axial);
    assert.equal(p.audit.axial.checks.length, 5);
    assert.ok(p.audit.axial.checks.every(row => row.levelId === 'N1'));
    const rows = await readRows(p.files.axialVerification);
    assert.deepEqual(rows.map(row => row.muro), ['XB', 'XT', 'YL', 'YM', 'YR']);
    assert.ok(rows.every(row => row.estado === 'CUMPLE' || row.estado === 'NO CUMPLE'));
    const service = await readRows(p.files.serviceMetering);
    assert.equal(service.length, 25); // Four storeys of walls and an independent roof.
    assert.ok(service.filter(row => row.nivel === 'Azotea').every(row => +row.peso_muro_tf === 0));
    assert.equal(p.audit.axial.mass.levels.length, 5);
    const roofItems = p.audit.axial.mass.levels.at(-1).result.contributions;
    assert.ok(roofItems.every(item => item.kind === "area-load" || item.kind === "live-load"));
    assert.ok(p.audit.axial.mass.levels.at(-2).result.contributions.some(item => item.kind === "lintel" && item.weight > 0));
    const load = p.audit.axial.mass.levels.flatMap(level => level.result.contributions)
      .filter(c => c.itemName === 'Parapetos').reduce((sum,c) => sum+c.weight,0);
    assert.ok(Math.abs(load-2*0.5*0.13*options.materials.specificWeights.masonry) < 1e-8);
    assert.ok(p.files.axialVerification.startsWith(options.intermediateDirectory));
    assert.ok(!JSON.stringify(p.files).includes('.json'));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('free area-weight items feed level masses, CM moments and user-directory reports', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-area-items-'));
  try {
    const options = config(directory);
    options.metering = { ...options.metering, areaWeights: [{ name: 'Mi capa', weightPerArea: 2,
      levels: ['N1'], targets: { categories: ['wall-x'], tags: ['XB'] }, surfaces: ['internal-tributary', 'solera-plan'] }] };
    const prepared = await ProjectAnalysisWorkflow.prepare(cad().query, {}, options);
    const levels = prepared.audit.mass.levels;
    const added = levels[0].result.contributions.filter(c => c.kind === 'area-load');
    assert.ok(added.length > 0);
    assert.ok(added.every(c => c.sourceTag === 'XB' && c.itemName === 'Mi capa'));
    assert.ok(levels.slice(1).every(l => !l.result.contributions.some(c => c.kind === 'area-load')));
    const r = levels[0].result;
    assert.ok(Math.abs(r.centerOfMass.x * r.totalWeight - r.contributions.reduce((s, c) => s + c.weight * c.centroid.x, 0)) < 1e-8);
    assert.equal(prepared.files.areaWeights, undefined);
    const csv = await readRows(prepared.files.metering);
    assert.ok(+csv.find(row => row.nivel === 'N1' && row.muro === 'XB')['Mi capa_tf'] > 0);
    assert.ok(csv.filter(row => row.muro !== 'XB' || row.nivel !== 'N1').every(row => +row['Mi capa_tf'] === 0));
    assert.ok(csv.every(row => row.categoria !== 'Dinteles'));
    await assert.rejects(access(join(options.intermediateDirectory, `${options.id}-partidas-por-area.csv`)));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('exclusive sill layer reuses lintel tributaries and assigns physical masonry and coatings to adjacent walls', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-sills-'));
  try {
    const options = config(directory);
    options.geometry = { ...options.geometry, layers: { ...options.geometry.layers, sills: 'ALFEIZARES' }, sill: { height: 1, integrated: ['A1'] } };
    options.metering = { ...options.metering, areaWeights: [{ name: 'Revestimiento alfeizar', weightPerArea: 2, surfaces: ['sill-faces'] }] };
    const { query } = cad(); const original = query.getGeometryByLayer;
    query.getGeometryByLayer = layer => layer === 'ALFEIZARES' ? Promise.resolve([rect('A1', 1.8, 1.93, 0.13, 1.5)]) : original(layer);
    const prepared = await ProjectAnalysisWorkflow.prepare(query, {}, options);
    assert.equal(prepared.audit.coverage.sourceWallCount, 5);
    assert.ok(prepared.audit.tributary.slabs.every(slab => Math.abs(slab.unassignedArea) < 1e-6));
    const contributions = prepared.audit.mass.levels[0].result.contributions;
    const sills = contributions.filter(item => item.kind === 'sill');
    assert.equal(sills.length, 2);
    assert.deepEqual(sills.map(item => item.sourceTag).sort(), ['XB', 'YM']);
    for (const item of sills) assert.ok(Math.abs(item.volume - 1.37 * 0.13 / 2) < 1e-8);
    assert.ok(Math.abs(sills[0].centroid.y - sills[1].centroid.y) > 0.6);
    const coating = contributions.filter(item => item.itemName === 'Revestimiento alfeizar');
    assert.ok(Math.abs(coating.reduce((sum, item) => sum + item.planArea, 0) - 2 * 1.37) < 1e-7);
    const rows = await readRows(prepared.files.metering);
    assert.equal(rows.length, 20);
    assert.ok(rows.filter(row => row.nivel === 'N1' && ['XB', 'YM'].includes(row.muro)).every(row => +row.peso_alfeizar_tf > 0));
    for (const tag of ['XB', 'YM']) {
      const row = rows.find(row => row.nivel === 'N1' && row.muro === tag);
      assert.ok(Math.abs(+row.area_alfeizar_m2 - 1.37 * 0.13 / 2) < 1e-8);
      assert.ok(Math.abs(+row.longitud_alfeizar_m - 1.37 / 2) < 1e-8);
      assert.ok(Math.abs(+row.area_dintel_m2 - 1.37 * 0.13 / 2) < 1e-8);
      assert.ok(Math.abs(+row.longitud_dintel_m - 1.37 / 2) < 1e-8);
      assert.ok(Math.abs(+row.area_solera_m2 - +row.area_muro_m2) < 1e-8);
    }
    assert.ok(rows.filter(row => !['XB', 'YM'].includes(row.muro)).every(row => +row.area_alfeizar_m2 === 0 && +row.area_dintel_m2 === 0 && +row.longitud_dintel_m === 0 && +row.longitud_alfeizar_m === 0));
    assert.ok(rows.every(row => row.categoria !== 'Dinteles'));
    assert.equal(prepared.model.sillFrames.filter(frame => frame.role === 'sill').length, 1);
    assert.equal(prepared.model.lintels.filter(frame => frame.role === 'sill').length, 3);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('one selected CAD snapshot feeds sections, exact tributary live loads, R6 forces, placement and wall reports', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-project-'));
  try {
    const { query, reads } = cad();
    const prepared = await ProjectAnalysisWorkflow.prepare(query, {}, config(directory));
    for (const file of Object.values(prepared.files)) assert.equal(file.startsWith(join(directory, 'intermedios')), true);
    assert.ok([...reads.values()].every(count => count === 1));
    assert.equal(prepared.audit.coverage.sourceWallCount, 5);
    assert.equal(prepared.audit.coverage.analyticalLintelCount, 4);
    assert.equal(prepared.model.baseElevation, 2);
    assert.ok(prepared.audit.rigidity.walls.every(wall => wall.height === 2.8));
    assert.equal(prepared.files.metering, prepared.files.meteringDetail);
    assert.equal(prepared.files.forces, prepared.files.seismicDetail);
    assert.deepEqual(prepared.model.loadCaseIds, ['SX', 'TX', 'SY', 'TY']);
    assert.ok(prepared.audit.torsion.application.combinations.some(item => item.id === 'ENVOLVENTE_Y'));
    const { mass, seismic, tributary } = prepared.audit;
    assert.equal(seismic.input.reductionFactor, 6);
    assert.equal(seismic.periodSeconds, 12 / 60); // height above base, independent of placement.
    assert.ok(Math.abs(seismic.baseShear.baseShearKN - mass.totalWeight * 0.25 * 2.5 / 6) < 1e-10);
    assert.ok(Math.abs(seismic.forces.reduce((sum, force) => sum + force.forceKN, 0) - seismic.baseShear.baseShearKN) < 1e-10);
    const area = tributary.slabs.flatMap(slab => slab.cells).reduce((sum, cell) => sum + cell.area, 0);
    for (const level of mass.levels) {
      for (const item of level.result.contributions) {
        assert.ok(item.calculation?.factors.length > 0);
        const product = item.calculation.factors.reduce((total, factor) => total * factor.value, 1);
        assert.ok(Math.abs(product - item.weight) < Math.max(1e-10, item.weight * 1e-12));
      }
      const live = level.result.contributions.filter(item => item.kind === 'live-load').reduce((sum, item) => sum + item.weight, 0);
      const roof = level.index === mass.levels.length - 1;
      const q = roof ? project.metering.roof.liveLoadPerArea : project.metering.liveLoadPerArea;
      const factor = roof ? project.metering.roof.seismicLiveLoadFactor : project.metering.seismicLiveLoadFactor;
      assert.ok(Math.abs(live - area * q * factor) < 1e-10);
      assert.ok(level.result.contributions.every(item => ['XB', 'XT', 'YL', 'YR', 'YM'].includes(item.sourceHandle)));
    }
    assert.ok(!JSON.stringify(prepared.audit.selection).includes('_COPY'));
    const sectionCsv = await readFile(prepared.files.sections, 'utf8');
    assert.match(sectionCsv, /^\uFEFFmuro,A_m2,xc_m,yc_m,Ix_m4,Iy_m4,Ip_m4,rx_m,ry_m,p_m,kx,ky/);
    assert.match(await readFile(prepared.files.tributary, 'utf8'), /XB,/);
    assert.match(await readFile(prepared.files.meteringDetail, 'utf8'), /peso_muro_tf,peso_tarrajeo_tf/);
    assert.match(await readFile(prepared.files.massCenters, 'utf8'), /sum_peso_x_tf-m/);
    assert.equal((await readFile(prepared.files.rigidityDetail, 'utf8')).replace(/^\uFEFF/, '').split('\r\n')[0],
      'nivel,muro,direccion,altura_muro_m,E_tf/m2,G_tf/m2,I_m4,As_m2,K_tf/m');
    assert.match(await readFile(prepared.files.rigidityCenters, 'utf8'), /xcr_m/);
    assert.match(await readFile(prepared.files.seismicDetail, 'utf8'), /peso_hk_tf_m/);
    assert.match(await readFile(prepared.files.torsion, 'utf8'), /^TX,/m);
    const result = await ProjectAnalysisWorkflow.analyze(prepared, [strategy()]);
    assert.equal(result.files.wallActions, undefined);
    assert.equal(result.files.detail, undefined);
    assert.equal(result.files.envelope, undefined);
    const xPath=result.files.etabsReports['11-muros-x-dominantes.csv'];
    const yPath=result.files.etabsReports['12-muros-y-dominantes.csv'];
    const detail = await readFile(xPath, 'utf8');
    assert.equal(detail.trim().split('\r\n').length, 3);
    assert.match(detail, /Muro,N1_Ve_tf,N1_Me_tf-m/);
    assert.match(detail, /XB,1,2,1,2,1,2,1,2/);
    assert.match(await readFile(yPath,'utf8'),/YL,1,2/);
    // Failed repeated runs remove stale CSVs and retain diagnostics.
    await assert.rejects(ProjectAnalysisWorkflow.analyze(prepared, [strategy(true)]), /coverage/);
    await assert.rejects(readFile(xPath), { code: 'ENOENT' });
    await assert.rejects(readFile(yPath), { code: 'ENOENT' });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('SAP2000 publishes the same dominant tables, removes stale force files and preserves unrelated exports',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'alba-sap-reports-'));
  try{
    const options=config(directory);
    options.sap2000={modelPath:join(directory,'modelo.sdb'),gridFilePath:join(directory,'grillas.s2k'),reportsDirectory:join(directory,'sap')};
    const prepared=await ProjectAnalysisWorkflow.prepare(cad().query,{},options);
    await mkdir(options.sap2000.reportsDirectory,{recursive:true});
    const old=join(options.sap2000.reportsDirectory,'08-muros-extremos.csv');
    const unrelated=join(options.sap2000.reportsDirectory,'notas.txt');
    await writeFile(old,'anterior');await writeFile(unrelated,'conservar');
    const solver={engine:'sap2000',analyze:async model=>({...await strategy().analyze(model),engine:'sap2000'})};
    const report=await ProjectAnalysisWorkflow.analyze(prepared,[solver]);
    assert.deepEqual(Object.keys(report.files.sap2000Reports),['11-muros-x-dominantes.csv','12-muros-y-dominantes.csv']);
    assert.match(await readFile(report.files.sap2000Reports['11-muros-x-dominantes.csv'],'utf8'),/XB,1,2,1,2/);
    assert.equal(report.files.wallActions,undefined);
    assert.equal(report.files.detail,undefined);
    assert.equal(report.files.envelope,undefined);
    await assert.rejects(readFile(old),{code:'ENOENT'});
    assert.equal(await readFile(unrelated,'utf8'),'conservar');
    assert.equal(await readFile(prepared.files.metering,'utf8').then(Boolean),true);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('the adopted R must be positive', () => {
  assert.throws(() => StaticSeismicLoadService.calculate({ levels: [] }, [], 0, { ...project.seismic, reductionFactor: 0 }), /R debe ser positivo/);
});

test('neutral modeling drives both the independent rigidity calculation and shared engine section areas',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-common-modeling-'));
 try{
  const options=config(directory);
  options.modeling={rigidArmMode:'end-offsets',wallSections:{inPlaneShearArea:'effective'}};
  const prepared=await ProjectAnalysisWorkflow.prepare(cad().query,{},options);
  assert.equal(prepared.etabsOptions.rigidArmMode,'end-offsets');
  assert.equal(prepared.etabsOptions.wallSections.inPlaneShearArea,'effective');
  for(const pier of prepared.model.wallPiers){
   assert.equal(pier.section.analysisShearArea,pier.section.effectiveShearArea);
   const row=prepared.audit.rigidity.walls.find(row=>row.wallId===pier.wallId&&row.levelId===pier.levelId);
   assert.equal(row.shearArea,pier.section.analysisShearArea);
  }
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('irregularity-adjusted R is published with its factors and reaches the assembled model loads',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-irregularity-'));
 try{
  const options=config(directory);
  options.seismic={...options.seismic,irregularityHeightFactor:.8,irregularityPlanFactor:.85};
  const prepared=await ProjectAnalysisWorkflow.prepare(cad().query,{},options);
  const csv=await readFile(prepared.files.analysisParameters,'utf8');
  assert.match(csv,/analisis,R_base,6/);
  assert.match(csv,/analisis,Ia,0.8/);assert.match(csv,/analisis,Ip,0.85/);
  assert.match(csv,/analisis,R,4.08/);
  assert.equal(prepared.audit.seismic.input.reductionFactor,4.08);
  const sx=prepared.model.loads.filter(load=>load.caseId===options.seismic.caseNames.x);
  assert.ok(Math.abs(sx.reduce((sum,load)=>sum+load.fx,0)-prepared.audit.seismic.baseShear.baseShearKN)<1e-8);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('duplicate tags on unfiltered plans remain errors with actionable handles', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-duplicate-'));
  try {
    const { query } = cad();
    const options = config(directory);
    delete options.geometry.planBounds;
    await assert.rejects(ProjectAnalysisWorkflow.prepare(query, {}, options), /tag XB is not unique: handles XB and XB_COPY/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('report CSVs use tf-cm, common plan-local coordinates, natural wall categories and conserved component weights', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-report-units-'));

  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < Math.max(1e-6, Math.abs(expected) * 1e-7), `${actual} != ${expected}`);
  try {
    const original = cad().query;
    const tags = { XB: 'M10X', XT: 'M2X', YL: 'M10Y', YR: 'M2Y', YM: 'M1Y', D: 'D1' };
    const query = {
      getGeometryByLayer: async layer => (await original.getGeometryByLayer(layer)).map(item => ({ ...item,
        points: item.points.map(p => ({ ...p, x: p.x + 1000, y: p.y + 2000 })) })),
      getTagsByHandles: async handles => Object.fromEntries(handles.map(handle => [handle, tags[handle] ?? handle])),
    };
    const options = config(directory);
    options.geometry.planBounds = { minX: 999, minY: 1999, maxX: 1005, maxY: 2004 };
    options.geometry.placement = { origin: { x: 20, y: -10, z: 2 } };
    options.reportUnits = { force: 'tf', length: 'cm' };
    options.seismic = { ...options.seismic, periodSeconds: 1.2 };
    const prepared = await ProjectAnalysisWorkflow.prepare(query, {}, options);
    assert.deepEqual(prepared.audit.reportPlanOrigin, { x: 1000, y: 2000 });
    for (const file of Object.values(prepared.files).filter(file => file.endsWith('.csv'))) {
      const header = (await readFile(file, 'utf8')).split('\r\n')[0];
      assert.doesNotMatch(header, /kN|handle|formula|CAD/i);
    }
    const metering = await readRows(prepared.files.meteringDetail);
    const parameters = await readRows(prepared.files.analysisParameters);
    const constants = new Map(parameters.filter(row => row.informe === 'metrado').map(row => [row.parametro, +row.valor]));
    const value = (row, key) => +(row[key] ?? constants.get(key) ?? 0);
    assert.deepEqual(metering.filter(r => r.nivel === 'N1').map(r => r.muro), ['M2X', 'M10X', 'M1Y', 'M2Y', 'M10Y']);
    for (const row of metering) {
      near(value(row, 'peso_muro_tf'), value(row, 'longitud_cm') * value(row, 'espesor_cm') * value(row, 'altura_tributaria_cm') * value(row, 'gamma_muro_tf/cm3'));
      assert.ok(+row.longitud_cm > 0 && +row.espesor_cm > 0);
      assert.ok(!Object.keys(row).some(key => key.startsWith('Volumen_')));
      near(value(row, 'peso_losa_tf'), +row.area_tributaria_cm2 * value(row, 'q_losa_tf/cm2'));
      near(+row.area_solera_cm2, +row.longitud_cm * +row.espesor_cm);
      near(value(row, 'peso_solera_tf'), +row.area_solera_cm2 * options.geometry.slab.thickness * 100 * value(row, 'gamma_concreto_tf/cm3'));
      near(value(row, 'peso_dintel_tf'), +row.area_dintel_cm2 * options.geometry.lintel.depths.D * 100 * value(row, 'gamma_concreto_tf/cm3'));
      near(+row.longitud_dintel_cm * 13, +row.area_dintel_cm2);
      near(value(row, 'peso_cv_sismico_tf'), +row.area_tributaria_cm2 * value(row, 'q_cv_tf/cm2') * value(row, 'factor_cv'));
      near(+row.peso_total_tf, ['peso_muro_tf', 'peso_tarrajeo_tf', 'peso_solera_tf', 'peso_dintel_tf', 'peso_losa_tf', 'peso_cv_sismico_tf'].reduce((sum, key) => sum + +row[key], 0));
    }
    const centers = await readRows(prepared.files.massCenters);
    const details = await readRows(prepared.files.massCenterDetail);
    const contributions=await readRows(prepared.files.massContributions);
    assert.equal(contributions.length,prepared.audit.mass.levels.flatMap(level=>level.result.contributions).filter(item=>item.weight!==0).length);
    for(const row of details){
      const parts=contributions.filter(item=>item.nivel===row.nivel&&item.muro===row.muro);
      near(parts.reduce((sum,item)=>sum+ +item.peso_tf,0),+row.peso_tf);
      near(parts.reduce((sum,item)=>sum+ +item['peso_x_tf-cm'],0),+row['peso_x_tf-cm']);
      near(parts.reduce((sum,item)=>sum+ +item['peso_y_tf-cm'],0),+row['peso_y_tf-cm']);
      for(const item of parts){
        near(+item['peso_x_tf-cm'],+item.peso_tf* +item.xcm_cm);
        near(+item['peso_y_tf-cm'],+item.peso_tf* +item.ycm_cm);
      }
    }
    assert.ok(contributions.some(item=>item.partida==='Losa'));
    assert.ok(contributions.some(item=>item.partida==='Carga viva participante'));
    for (const row of centers) {
      const items = details.filter(item => item.nivel === row.nivel);
      const p = items.reduce((sum, item) => sum + +item.peso_tf, 0);
      const px = items.reduce((sum, item) => sum + +item['peso_x_tf-cm'], 0);
      const py = items.reduce((sum, item) => sum + +item['peso_y_tf-cm'], 0);
      near(+row.sum_peso_tf, p); near(+row.xcm_cm, px / p); near(+row.ycm_cm, py / p);
      near(metering.filter(item => item.nivel === row.nivel).reduce((sum, item) => sum + +item.peso_total_tf, 0), p);
      assert.ok(+row.xcm_cm >= 0 && +row.xcm_cm <= 400);
      assert.ok(+row.ycm_cm >= 0 && +row.ycm_cm <= 300);
    }
    const cr = await readRows(prepared.files.rigidityCenters);
    const crDetails=await readRows(prepared.files.rigidityCenterDetail);
    assert.equal(crDetails.length,prepared.audit.rigidity.walls.length);
    for (const row of cr) {
      const walls=crDetails.filter(item=>item.nivel===row.nivel);
      for(const [detail,total] of [['Kx_tf/cm','sum_Kx_tf/cm'],['Ky_tf/cm','sum_Ky_tf/cm'],['Kx_y_tf','sum_Kx_y_tf'],['Ky_x_tf','sum_Ky_x_tf']]){
        near(walls.reduce((sum,item)=>sum+ +item[detail],0),+row[total]);
      }
      for(const wall of walls){
        near(+wall.Kx_y_tf,+wall['Kx_tf/cm']* +wall.yc_cm);
        near(+wall.Ky_x_tf,+wall['Ky_tf/cm']* +wall.xc_cm);
        if(wall.categoria==='Muros X')assert.equal(+wall['Ky_tf/cm'],0);
        else assert.equal(+wall['Kx_tf/cm'],0);
      }
      near(+row.xcr_cm, +row.sum_Ky_x_tf / +row['sum_Ky_tf/cm']);
      near(+row.ycr_cm, +row.sum_Kx_y_tf / +row['sum_Kx_tf/cm']);
    }
    const forces = await readRows(prepared.files.seismicDetail);
    assert.deepEqual(Object.keys(forces[0]), ['nivel', 'peso_tf', 'altura_cm', 'peso_hk_tf_cm^1.35', 'alpha', 'fuerza_tf']);
    for (const name of ['Z', 'U', 'S', 'C', 'R', 'periodo_s', 'exponente_k', 'peso_edificio_tf', 'cortante_basal_tf']) {
      assert.equal(parameters.filter(row => row.informe === 'analisis' && row.parametro === name).length, 1);
    }
    assert.equal(parameters.find(row => row.informe === 'analisis' && row.parametro === 'R').valor, '6');
    const cmKeys = details.map(row => [row.nivel, row.muro, row.xcm_cm, row.ycm_cm].join('|'));
    assert.equal(new Set(cmKeys).size, cmKeys.length);
    const cases = await readRows(prepared.files.seismicCases);
    assert.equal(cases.length, 6); // Its earthquake, its torsion and 30% of the other, per direction; no pattern=self, factor=1 filler rows.
    assert.ok(cases.every(row => row.caso !== row.patron));
    const first = forces[0];
    near(+first['peso_hk_tf_cm^1.35'], prepared.audit.seismic.distributionTerms[0] / (9.80665 * 0.01 ** 1.35));
    const torsion = await readRows(prepared.files.torsion);
    // The torsion case carries only the moments: F of the earthquake of its direction times the accidental eccentricity.
    const lateral = torsion.find(row => row.caso === 'SX' && row.nivel === 'N1'), accidental = torsion.find(row => row.caso === 'TX' && row.nivel === 'N1');
    assert.equal(+accidental.Fx_tf, 0);
    near(+accidental['Mz_accidental_tf-cm'], +lateral.Fx_tf * +accidental.e_accidental_cm);
    const sections = await readRows(prepared.files.sections);
    assert.deepEqual(sections.map(row => row.muro), ['M2X', 'M10X', 'M1Y', 'M2Y', 'M10Y']);
    assert.ok(sections.every(row => +row.xc_cm >= 0 && +row.xc_cm <= 400 && +row.yc_cm >= 0 && +row.yc_cm <= 300));
    const section = prepared.audit.sections.x.find(item => tags[item.reference.handle] === sections[0].muro);
    const properties = wallSectionProperties(section, prepared.audit.reportPlanOrigin);
    near(+sections[0].A_cm2, properties.A * 10000);
    near(+sections[0].Ix_cm4, properties.Ix * 1e8);
    const tributary = await readRows(prepared.files.tributary);
    assert.deepEqual(tributary.map(row => row.muro), ['M2X', 'M10X', 'M1Y', 'M2Y', 'M10Y']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('disabled load components omit empty columns and zero-weight CM rows without losing level data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-compact-reports-'));
  try {
    const options = config(directory);
    options.metering = { ...options.metering, includePlaster: false, includeBondBeams: false, liveLoadPerArea: 0, roof: { liveLoadPerArea: 0, seismicLiveLoadFactor: 0.25 } };
    const prepared = await ProjectAnalysisWorkflow.prepare(cad().query, {}, options);
    const detail = await readFile(prepared.files.meteringDetail, 'utf8');
    const header = detail.split('\r\n')[0];
    assert.doesNotMatch(header, /peso_tarrajeo|Volumen_tarrajeo|peso_solera|Volumen_solera|peso_cv_sismico/);
    const cm = await readFile(prepared.files.massCenterDetail, 'utf8');
    assert.doesNotMatch(cm, /Carga viva participante|Tarrajeo|Solera/);
    assert.equal((await readFile(prepared.files.massCenters, 'utf8')).trim().split('\r\n').length, options.geometry.levels.length + 1);
    const seismicHeader = (await readFile(prepared.files.forces, 'utf8')).split('\r\n')[0];
    assert.doesNotMatch(seismicHeader, /Fx_SX|Fy_SY|periodo_s|,R|CM_local/);
    assert.match(seismicHeader, /fuerza_tf/);
    assert.ok(prepared.audit.mass.levels.every(level => level.result.totalWeight > 0));
  } finally { await rm(directory, { recursive: true, force: true }); }
});


test('xlsx-only and both modes share preparation and analysis tables in one workbook', async () => {
  const { default: ExcelJS } = await import('exceljs');
  for (const format of ['xlsx', 'both']) {
    const directory = await mkdtemp(join(tmpdir(), 'alba-project-excel-'));
    try {
      const options = config(directory);
      options.reports = { format, excelFilePath: join(directory, 'informe.xlsx') };
      const prepared = await ProjectAnalysisWorkflow.prepare(cad().query, {}, options);
      assert.equal(prepared.files.workbook, options.reports.excelFilePath);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(options.reports.excelFilePath);
      assert.ok(book.getWorksheet('Metrado')); assert.ok(book.getWorksheet('Centros de rigidez'));
      assert.equal(book.getWorksheet('CR por muro').rowCount,prepared.audit.rigidity.walls.length+1);
      assert.equal(book.getWorksheet('CM por aporte').rowCount,prepared.audit.mass.levels.flatMap(level=>level.result.contributions).filter(item=>item.weight!==0).length+1);
      assert.equal(book.getWorksheet('Acciones por muro'), undefined);
      assert.equal(book.getWorksheet('Metrado').rowCount, 5 * 4 + 1);
      const report = await ProjectAnalysisWorkflow.analyze(prepared, [strategy()]);
      assert.equal('procedure' in prepared.files, false);
      assert.equal('results' in report.files, false);
      assert.deepEqual((await readdir(directory, { recursive: true })).filter(file => file.endsWith('.json')), []);
      const final = new ExcelJS.Workbook(); await final.xlsx.readFile(report.files.workbook);
      assert.equal(final.getWorksheet('Acciones por muro'),undefined); assert.equal(final.getWorksheet('Envolventes'),undefined);
      assert.equal(final.getWorksheet('ETABS Muros X Ve Me').rowCount,4);
      assert.equal(final.getWorksheet('ETABS Muros Y Ve Me').rowCount,5);
      assert.equal(final.worksheets.filter(s => s.name === 'Metrado').length, 1);
      assert.equal(final.getWorksheet('Resumen').getCell('B3').value, 'Analisis completado');
      if (format === 'xlsx') {
        assert.deepEqual(Object.keys(prepared.files).sort(), ['workbook']);
        assert.deepEqual((await readdir(options.intermediateDirectory)).filter(f => f.endsWith('.csv')), []);
        assert.deepEqual((await readdir(directory)).filter(f => f.endsWith('.csv')), []);
        assert.equal(report.files.wallActions, undefined);
        await assert.rejects(ProjectAnalysisWorkflow.analyze(prepared, [strategy(true)]), /coverage/);
        const failed = new ExcelJS.Workbook(); await failed.xlsx.readFile(report.files.workbook);
        assert.equal(failed.getWorksheet('Acciones por muro'), undefined);
        assert.equal(failed.getWorksheet('ETABS Muros X Ve Me'),undefined);
        assert.match(failed.getWorksheet('Resumen').getCell('B3').value, /Analisis fallido/);

      } else {
        assert.match(await readFile(report.files.etabsReports['11-muros-x-dominantes.csv'], 'utf8'), /Muro/);
        assert.ok(prepared.files.metering.endsWith('.csv'));
      }
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
});


test('model-only project skips slabs, metering, seismic parameters and report destinations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-model-only-'));
  try {
    const options = config(directory);
    options.geometry.layers.slabs = 'UNUSED_SLABS';
    options.intermediateDirectory = '';
    options.etabsReportsDirectory = '';
    options.reports = { format: 'xlsx', excelFilePath: '' };
    Object.defineProperty(options, 'metering', { get() { throw new Error('Metering must not be read'); } });
    Object.defineProperty(options, 'seismic', { get() { throw new Error('Seismic must not be read'); } });
    const fixture = cad();
    const prepared = await ProjectAnalysisWorkflow.prepareModel(fixture.query, {}, options);
    assert.deepEqual(prepared.model.loadCaseIds, []);
    assert.deepEqual(prepared.model.loads, []);
    assert.equal(prepared.model.wallPiers.length, 20);
    assert.equal(prepared.model.lintels.length, 4);
    assert.equal(prepared.model.floorConstraints.length, 4);
    assert.equal(prepared.model.baseElevation, 2);
    assert.ok(prepared.model.wallPiers.every(wall => wall.section.area > 0));
    assert.equal(prepared.etabsOptions.seismicApplication, undefined);
    assert.equal(fixture.reads.has('UNUSED_SLABS'), false);
    assert.deepEqual(prepared.files, {});
    assert.deepEqual(await readdir(directory), []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});


test('selected preparation creates sections without requiring lintel connections, mass inputs or a solver', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'alba-sections-only-'));
 try {
  const options = config(directory), fixture = cad();
  Object.defineProperty(options,'seismic',{get(){throw new Error('No seismic inputs');}});
  Object.defineProperty(options,'metering',{get(){throw new Error('No metering inputs');}});
  const query = { ...fixture.query, getGeometryByLayer: async layer => layer === options.geometry.layers.lintels
   ? [rect('UNSUPPORTED', 10, 11, 0, 0.13)] : fixture.query.getGeometryByLayer(layer) };
  const result = await ProjectAnalysisWorkflow.prepareReports(query, {}, options, { sections: true, tributary: false, metering: false });
  assert.deepEqual(Object.keys(result.files), ['sections']);
  assert.ok((await readFile(result.files.sections,'utf8')).length > 100);
  assert.deepEqual(await readdir(options.intermediateDirectory), [`${options.id}-secciones.csv`]);
 } finally { await rm(directory,{recursive:true,force:true}); }
});

test('preparation reuses metering/axial and tributary reports without seismic parameters or models', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'alba-reports-only-'));
 try {
  const options = config(directory);
  Object.defineProperty(options,'seismic',{get(){throw new Error('No seismic inputs');}});
  options.metering = { ...options.metering, axial: {enabled:true,fm:6000,roofAreaWeights:[]} };
  const result = await ProjectAnalysisWorkflow.prepareReports(cad().query, {}, options, { sections: false, tributary: true, metering: true });
  assert.ok(result.files.metering && result.files.tributary && result.files.serviceMetering);
  const names = await readdir(options.intermediateDirectory);
  assert.ok(!names.some(name => /fuerzas|torsion|casos|rigideces|secciones/.test(name)));
  assert.ok(!names.some(name => name.endsWith('.json')));
  assert.equal((await readRows(result.files.axialVerification)).length, 5);
  const xlsx = options; xlsx.reports = {format:'xlsx',excelFilePath:join(directory,'report.xlsx')};
  const workbook = await ProjectAnalysisWorkflow.prepareReports(cad().query, {}, xlsx, {sections:true,tributary:false,metering:false});
  assert.deepEqual(Object.keys(workbook.files), ['workbook']);
  assert.ok((await readFile(workbook.files.workbook)).length > 100);
 } finally { await rm(directory,{recursive:true,force:true}); }
});


test('prepared geometry is reused for E030 without CAD rereads, section fusion or member reassembly',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'alba-model-reuse-'));
 try{
  const options=config(directory),original=cad();
  const legacy=await ProjectAnalysisWorkflow.prepare(original.query,{},options);
  const snapshot=await CadGeometrySnapshot.capture(original.query,Object.values(options.geometry.layers));
  const geometryOnly=await ProjectAnalysisWorkflow.prepareModel(snapshot,{},options);
  assert.deepEqual(geometryOnly.model.loadCaseIds,[]);assert.equal(geometryOnly.model.loads.length,0);
  const before=JSON.stringify(geometryOnly.model),reads=[...original.reads];
  // The active drawing can change; this analysis must still use its explicitly prepared snapshot.
  const changed=await original.query.getGeometryByLayer('MUROS_X');changed[0].points[0].x+=1000;
  const afterMutation=[...original.reads];
  const reused=await ProjectAnalysisWorkflow.prepare(snapshot,{},options,()=>{},geometryOnly);
  assert.deepEqual([...original.reads],afterMutation);
  assert.equal(JSON.stringify(geometryOnly.model),before);
  assert.equal(reused.model.wallPiers,geometryOnly.model.wallPiers);
  assert.equal(reused.model.rigidArms,geometryOnly.model.rigidArms);
  assert.equal(reused.model.lintels,geometryOnly.model.lintels);
  assert.deepEqual(reused.model.loadCaseIds,legacy.model.loadCaseIds);
  assert.deepEqual(reused.model.loads,legacy.model.loads);
  assert.equal(reused.model.nodes.length,legacy.model.nodes.length);
  reused.model.nodes.forEach((node,i)=>{const other=legacy.model.nodes[i];assert.equal(node.id,other.id);for(const key of ['x','y','z'])assert.ok(Math.abs(node[key]-other[key])<1e-7,`${node.id} ${key}`);});
  assert.deepEqual(reused.audit.coverage,legacy.audit.coverage);
  assert.ok(reads.length>0);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('computing and solving write nothing; publication happens once the solution exists', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-flow-'));
  try {
    const options = config(directory);
    const { query } = cad();
    let runs = 0;
    const solver = { engine: 'opensees', analyze: async (model) => { runs += 1; return { ...await strategy().analyze(model), engine: 'opensees' }; } };
    const computed = await ProjectAnalysisWorkflow.computeLoads(query, options);
    const solution = await ProjectAnalysisWorkflow.solve(computed, [solver]);
    assert.deepEqual(await readdir(directory), [], 'no report before publishing');
    assert.equal(runs, 1);
    const report = await ProjectAnalysisWorkflow.exportResults(query, undefined, computed, solution, { ...options, reportUnits: { force: 'tf', length: 'm' } });
    assert.ok((await readdir(directory)).length > 0);
    assert.equal(runs, 1, 'publishing never runs an engine');
    const internal = solution.internal.openSees;
    const shown = report.result.openSees.cases[0].wallActions[0].shear;
    assert.ok(Math.abs(shown * 9.80665 - internal.cases[0].wallActions[0].shear) < 1e-9, 'units apply to the report, not to the solution');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('a failed engine leaves no files behind; drawings require an explicit drawing at publication', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-flow-'));
  try {
    const options = config(directory);
    const { query } = cad();
    const computed = await ProjectAnalysisWorkflow.computeLoads(query, options);
    await assert.rejects(ProjectAnalysisWorkflow.solve(computed, [{ engine: 'opensees', analyze: async () => { throw new Error('solver'); } }]), /solver/);
    assert.deepEqual(await readdir(directory), []);
    const solution = await ProjectAnalysisWorkflow.solve(computed, [strategy()]);
    const drawn = { ...options, drawings: { ...options.drawings, sections: { ...options.drawings.sections, enabled: true } } };
    await assert.rejects(ProjectAnalysisWorkflow.exportResults(query, undefined, computed, solution, drawn));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
