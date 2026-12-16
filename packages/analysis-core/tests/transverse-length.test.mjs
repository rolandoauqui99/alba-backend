import test from 'node:test';
import assert from 'node:assert/strict';
import {compileTransverseLengthFormula,DEFAULT_TRANSVERSE_LENGTH_EXPRESSION} from '../dist/analysis/TransverseLength.js';
import {GeometryFuser} from '../dist/analysis/GeometryFuser.js';
const rect=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,area:(x1-x0)*(y1-y0),length:2*(x1-x0+y1-y0),points:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>({x,y,z:0}))});
const main=rect('main',-2,-.1,2,.1),cross=rect('cross',-.1,-3,.1,3);
const contributions=(expression,delimiters=[])=>GeometryFuser.contributions(main,[{geometry:cross,lengthLimiter:compileTransverseLengthFormula(expression)}],delimiters);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const ymax=rings=>Math.max(...rings.flat().map(p=>p.y));
test('formula variables, precedence and safe mathematical functions',()=>{
 close(compileTransverseLengthFormula('min(L/2, max(6*t, Lnr/4))')(.2,8,{longitudinalLength:6}),2);
 close(compileTransverseLengthFormula('max(6*t,Lnr/4)')(.2,8,{longitudinalLength:6}),2);
 close(compileTransverseLengthFormula('sqrt(4)+log(100)+ln(e)+2^3')(.2,8),13);
 for(const expression of ['','min(t,)','unknown+1','globalThis','t.constructor','-0.1','1/0'])assert.throws(()=>compileTransverseLengthFormula(expression),expression);
 const negative=compileTransverseLengthFormula('-t');assert.throws(()=>negative(.2,2));
 const invalid=compileTransverseLengthFormula('1/(Lnr-Lnr)');assert.throws(()=>invalid(.2,2));
});
test('geometry clamps every rule, including legacy callbacks, and zero removes flanges completely',()=>{
 close(ymax(contributions('100')),3);
 close(ymax(contributions('0.5')),.6);
 assert.deepEqual(contributions('0'),[]);
 const original=GeometryFuser.fuseAtContactPoint(main,[]);
 assert.deepEqual(GeometryFuser.fuseAtContactPoint(main,[{geometry:cross,lengthLimiter:()=>0}]),original);
 const capped=GeometryFuser.contributions(main,[{geometry:cross,lengthLimiter:()=>100}]);close(ymax(capped),3);
 assert.throws(()=>GeometryFuser.contributions(main,[{geometry:cross,lengthLimiter:()=>NaN}]));
 // L belongs to the longitudinal reference wall (4), not the transverse wall (6).
 close(ymax(contributions('L/10')),.5);
});
test('geometric delimiters remain an independent hard ceiling',()=>{
 const delimiter=rect('next',-2,1,2,1.2);
 close(ymax(contributions('100',[delimiter])),1);
 close(ymax(contributions('Lnr',[delimiter])),1);
});

test('t is the transverse-wall thickness in each fusion direction',()=>{
 const wideCross=rect('wide',-.2,-3,.2,3);
 const rings=GeometryFuser.contributions(main,[{geometry:wideCross,lengthLimiter:compileTransverseLengthFormula('6*t')}]);
 close(ymax(rings),2.5); // .1 longitudinal half-thickness + 6 * .4 transverse thickness.
 close(Math.max(...rings.flat().map(p=>p.x)),.2); // Physical transverse thickness remains .4.
 close(Math.min(...rings.flat().map(p=>p.x)),-.2);
 const reversed=GeometryFuser.contributions(wideCross,[{geometry:main,lengthLimiter:compileTransverseLengthFormula('t')}]);
 close(Math.max(...reversed.flat().map(p=>p.x)),.4); // .2 + .2: the former study wall is now transverse.
});

test('tl supplies the longitudinal thickness independently of t, with the same geometric ceiling',()=>{
 const wideCross=rect('wide',-.2,-3,.2,3);
 const rings=GeometryFuser.contributions(main,[{geometry:wideCross,lengthLimiter:compileTransverseLengthFormula('6*tl')}]);
 close(ymax(rings),1.3); // .1 + 6*.2, rather than 6*.4 for the transverse wall.
 const evaluate=compileTransverseLengthFormula('tl+t');
 close(evaluate(.4,3,{longitudinalLength:4,longitudinalThickness:.2}),.6);
 assert.throws(()=>evaluate(.4,3,{longitudinalLength:4}),/espesor longitudinal/);
 close(ymax(contributions('100*tl')),3);
 const fallback=compileTransverseLengthFormula(DEFAULT_TRANSVERSE_LENGTH_EXPRESSION);
 for(const [t,lnr] of [[.13,.4],[.13,2],[.24,8]])close(fallback(t,lnr),Math.min(lnr/2,Math.max(lnr/4,6*t)));
});
