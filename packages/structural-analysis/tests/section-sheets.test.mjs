import test from 'node:test';
import assert from 'node:assert/strict';
import { SectionSheetLayoutPlanner, SectionSheetDrawer, ProjectSectionDrawingService } from '../dist/index.js';
import { WideColumnSectionFactory } from '../dist/geometry/WideColumnSectionFactory.js';
import { etabsWallSectionProperties } from '../dist/strategies/etabs/EtabsWallSectionProperties.js';

const entries=[['M10X','x',0,4,0,.2],['M2X','x',100,104,200,200.2],['M1Y','y',20,20.2,10,14]].map(([tag,direction,x0,x1,y0,y1])=>({tag,direction,
 polygon:[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}],centroid:{x:(x0+x1)/2,y:(y0+y1)/2},
 properties:{area:.8,as2:.7,as3:.6,i33:.9,i22:9e-9}}));

test('sheets sort naturally, preserve direction and geometry, enlarge to fit and cross the actual centroid',()=>{
 const original=structuredClone(entries),sheets=new SectionSheetLayoutPlanner().plan(entries,{columns:1});
 assert.equal(sheets.length,2);
 assert.ok(sheets[0].scale>1);
 assert.ok(sheets[1].scale>1);
 const titles=sheets[0].primitives.filter(p=>p.kind==='text'&&p.text.startsWith('MURO')).map(p=>p.text);
 assert.deepEqual(titles,['MURO M2X','MURO M10X']);
 const outlines=sheets[0].primitives.filter(p=>p.role==='outline');
 for(const section of outlines)assert.ok(Math.abs(section.points[1].x-section.points[0].x-4*sheets[0].scale)<1e-10);
 const outline=sheets[0].primitives.find(p=>p.role==='outline');
 const c={x:(outline.points[0].x+outline.points[2].x)/2,y:(outline.points[0].y+outline.points[2].y)/2};
 const axes=sheets[0].primitives.filter(p=>p.kind==='polyline'&&p.role==='axes').slice(0,4);
 assert.equal(axes.length,4);
 assert.ok(Math.abs(axes[0].points[0].y-c.y)<1e-10);
 assert.ok(Math.abs(axes[2].points[0].x-c.x)<1e-10);
 assert.ok(Math.abs(outline.points[1].x-outline.points[0].x-4*sheets[0].scale)<1e-10);
 assert.deepEqual(entries,original);
 const youtline=sheets[1].primitives.find(p=>p.role==='outline');
 assert.ok(youtline.points[2].y-youtline.points[0].y>youtline.points[1].x-youtline.points[0].x);
});

test('a large section reduces only its own direction and all outlines fit their drawing cells',()=>{
 const planner=new SectionSheetLayoutPlanner(),original=planner.plan(entries);
 const large={...entries[2],polygon:entries[2].polygon.map(p=>({x:p.x*100,y:p.y*100})),
  centroid:{x:entries[2].centroid.x*100,y:entries[2].centroid.y*100}};
 const sheets=planner.plan([...entries.slice(0,2),large]);
 assert.equal(sheets[0].scale,original[0].scale);
 assert.ok(sheets[1].scale<1);
 assert.ok(sheets[1].scale<original[1].scale);
 const settings=SectionSheetLayoutPlanner.settings();
 for(const sheet of sheets){
  const outlines=sheet.primitives.filter(p=>p.role==='outline');
  outlines.forEach((outline,i)=>{
   const left=sheet.origin.x+(i%sheet.columns)*settings.cellWidth;
   const top=sheet.origin.y-Math.floor(i/sheet.columns)*settings.cellHeight;
   for(const p of outline.points){
    assert.ok(p.x>=left&&p.x<=left+settings.cellWidth);
    assert.ok(p.y<=top-4*settings.textHeight&&p.y>=top-settings.cellHeight+15*settings.textHeight);
   }
  });
 }
 assert.deepEqual(sheets[0].primitives.filter(p=>p.kind==='text'),original[0].primitives.filter(p=>p.kind==='text'));
});

test('annotations use configured length powers, CSI shear direction and scientific residuals',()=>{
 const sheets=new SectionSheetLayoutPlanner().plan(entries,{}, {length:'cm',scale:100});
 const text=sheets.map(s=>s.primitives.filter(p=>p.kind==='text').map(p=>p.text).join('\n'));
 assert.match(text[0],/A = 8000.0000 cm2/);
 assert.match(text[0],/AS2 = 7000.0000 cm2/);
 assert.doesNotMatch(text[0],/AS3 =/);
 assert.match(text[1],/AS3 = 6000.0000 cm2/);
 assert.match(text[0],/I33 = 90000000.0000 cm4/);
 const residual=new SectionSheetLayoutPlanner().plan(entries,{showOutOfPlaneShearArea:true})[0].primitives.filter(p=>p.kind==='text').map(p=>p.text).join('\n');
 assert.match(residual,/I22 = 9.00e-9 m4/);
 assert.match(residual,/AS3 = 0.6000 m2/);
 assert.match(residual,/xcm = 2.0000 m; ycm = 0.1000 m/);
 assert.doesNotMatch(residual,/en plano|fuera del plano|CSI:|Factor grafico|2 \(X\)|3 \(Y\)/);
 const axes=sheets[0].primitives.filter(p=>p.kind==='text'&&p.role==='axes').map(p=>p.text);
 assert.ok(axes.includes('22')&&axes.includes('33'));
});

test('invalid layout or overlapping sheets fail before drawing; centroid axes can be disabled',()=>{
 const planner=new SectionSheetLayoutPlanner();
 for(const bad of [{columns:0},{columns:2.5},{textHeight:2},{decimals:9},{originX:{x:NaN,y:0}}])assert.throws(()=>planner.plan(entries,bad),/Laminas/);
 assert.throws(()=>planner.plan(entries,{originX:{x:0,y:0},originY:{x:0,y:0}}),/superponen/);
 assert.equal(planner.plan(entries,{centroidAxes:false})[0].primitives.some(p=>p.role==='axes'),false);
 const huge={...entries[0],polygon:entries[0].polygon.map(p=>({x:p.x*100,y:p.y*100})),centroid:{x:200,y:10}};
 const fitted=planner.plan([huge])[0];
 assert.ok(fitted.scale<1);
 assert.ok(fitted.primitives.filter(p=>p.role==='axes'&&p.kind==='polyline').flatMap(p=>p.points)
  .every(p=>p.x>=fitted.origin.x&&p.x<=fitted.origin.x+fitted.width&&p.y<=fitted.origin.y&&p.y>=fitted.origin.y-fitted.height));
});

test('AutoCAD adapter assigns separate layers and project adapter uses exact CSI properties',async()=>{
 const calls=[],cad={createLayer:async(...args)=>calls.push(['layer',...args]),text:async(...args)=>calls.push(['text',...args]),polyline:async(...args)=>calls.push(['polyline',...args])};
 const source={sectionResults:{x:[],y:[]},input:{walls:entries.map(e=>({id:e.tag,direction:e.direction,sectionPolygon:e.polygon,physicalPolygon:e.polygon,material:{elasticModulus:1e6,shearModulus:4e5}}))}};
 const options={reportUnits:{force:'tf',length:'m'},drawings:{sections:{enabled:true,presentation:'sheets',sheet:{},x:{layer:'X',color:'blue'},y:{layer:'Y',color:'red'}}},
 etabs:{modeling:{wallSections:{inPlaneShearArea:'gross',additional:{outOfPlaneShearArea:'effective'}}}}};
 await new ProjectSectionDrawingService().draw(cad,options,source);
 const expected=etabsWallSectionProperties(new WideColumnSectionFactory().create(source.input.walls[0],'x'),'x',1e-8,options.etabs.modeling.wallSections);
 assert.ok(calls.some(c=>c[0]==='text'&&c[3]===`AS2 = ${expected.as2.toFixed(4)} m2`));
 assert.ok(calls.some(c=>c[0]==='layer'&&c[1]==='X_EJES'));
 assert.equal(calls.filter(c=>c[0]==='polyline'&&['X','Y'].includes(c[3].layer)).length,3);
 calls.length=0;
 options.drawings.sections.presentation='plan';
 source.sectionResults={x:[{polygons:[entries[0].polygon]}],y:[]};
 await new ProjectSectionDrawingService().draw(cad,options,source);
 assert.ok(calls.some(c=>c[0]==='polyline'));
 assert.equal(calls.some(c=>c[0]==='text'),false);
});
