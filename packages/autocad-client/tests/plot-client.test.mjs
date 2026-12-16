import {nativeSession} from './helpers/nativeSession.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CadPlot,PlotScale} from '../dist/index.js';

const sheet=()=>({name:'LAMINA_01',paper:{device:'DWG To PDF.pc3',media:'installed-paper-name',orientation:'landscape'},
 views:[{name:'Planta',model:{unit:'m',bounds:{minX:0,minY:0,maxX:20,maxY:10}},paper:{x:10,y:10,width:220,height:120},scale:{denominator:100}},
 {name:'Seccion',model:{unit:'m',bounds:{minX:30,minY:0,maxX:32,maxY:2}},paper:{x:250,y:10,width:120,height:120},scale:{denominator:20},layers:['SECCIONES']}]});

test('plot scale converts model units to exact paper millimetres without fit-to-paper',()=>{
 const scales=new PlotScale();const view=sheet().views[0];
 assert.equal(scales.resolve(view),10); // 10 metres occupy 100 mm at 1:100.
 for(const[unit,length]of[['m',10],['cm',1000],['mm',10000]])assert.equal(scales.resolve({...view,model:{...view.model,unit}})*length,100);
 assert.equal(scales.resolve(sheet().views[1]),50);
 assert.doesNotThrow(()=>scales.validateSheet(sheet()));
 const invalid=sheet();invalid.views[0].paper.width=100;
 assert.throws(()=>scales.validateSheet(invalid),/no cabe/);
 assert.equal(invalid.views[0].scale.denominator,100);
});

test('plot API isolates queries, layout creation and PDF export from drawing commands',async()=>{
 const calls=[];
 const client=new CadPlot(nativeSession({send:async command=>{calls.push(command);return{ok:true,data:{value:'result'}};}}));
 for(const action of [()=>client.getDevices(),()=>client.getMedia('PDF.pc3'),()=>client.getStyles(),
  ()=>client.createSheet(sheet()),()=>client.exportPdf({layout:'LAMINA_01',filePath:'C:\\reports\\plano.pdf',overwrite:true})])assert.deepEqual(await action(),{value:'result'});
 assert.deepEqual(calls.map(c=>c.type),['getPlotDevices','getPlotMedia','getPlotStyles','createPlotSheet','exportPlotPdf']);
 assert.deepEqual(calls[3].options,sheet());
 assert.equal(calls[4].options.overwrite,true);
});

test('paper layout names use ActiveX iteration and exclude Model',async()=>{
 const client = new CadPlot({async *iterLayouts(){
  for(const name of ['Model','Layout1','LAMINA_A3'])yield {get:async member=>{assert.equal(member,'Name');return name;}};
 }});
 assert.deepEqual(await client.getLayouts(),['Layout1','LAMINA_A3']);
});

test('invalid sheet and file inputs abort before any bridge request',()=>{
 const calls=[];const client=new CadPlot(nativeSession({send:async c=>{calls.push(c);return{ok:true};}}));
 for(const mutate of [c=>c.views=[],c=>c.name='Model',c=>c.marginMm=-1,c=>c.views[0].model.unit='unknown',
  c=>c.views[0].scale.denominator=0,c=>c.views[0].model.bounds.maxX=Infinity,c=>c.views[1].name='Planta',c=>c.views[0].layers=[]]){
  const config=sheet();mutate(config);assert.throws(()=>client.createSheet(config));
 }
 for(const filePath of ['plano.pdf','C:plano.pdf','C:\\reports\\plano.png'])assert.throws(()=>client.exportPdf({layout:'LAMINA_01',filePath}));
 assert.throws(()=>client.exportPdf({layout:'Model',filePath:'C:\\reports\\plano.pdf'}));
 assert.equal(calls.length,0);
});

test('device, printable-area, busy plotter and existing-output errors are surfaced',async()=>{
 for(const error of ['Dispositivo no disponible','Fuera del area imprimible','AutoCAD ya esta procesando otro ploteo','El PDF ya existe']){
  const client=new CadPlot(nativeSession({send:async()=>({ok:false,error})}));
  await assert.rejects(client.exportPdf({layout:'LAMINA_01',filePath:'C:\\reports\\plano.pdf'}),message=>message.message===error);
 }
});
