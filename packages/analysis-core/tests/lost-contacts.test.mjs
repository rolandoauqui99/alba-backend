import test from 'node:test';
import assert from 'node:assert/strict';
import {lostContacts} from '../dist/geometry/ProjectGeometry.js';

const rect=(handle,x0,y0,x1,y1)=>({handle,type:'Polyline',closed:true,points:[{x:x0,y:y0,z:0},{x:x1,y:y0,z:0},{x:x1,y:y1,z:0},{x:x0,y:y1,z:0}]});
const geometry=(layers)=>({importedAt:'t',layers,tags:{}});
const WALLS=['MUROS'],TOL=1e-3;
const names=(pairs)=>pairs.map(pair=>[...pair].sort().join('-')).sort();

/** A wall under a transverse wall; a placa that cuts it, and the piece that continues above. */
const before=geometry({MUROS:[rect('W',0,0,.2,10),rect('T',-2,10,2,10.2),rect('P',-2,5,2,5.2),rect('N',0,5.2,.2,10)]});
const cut=geometry({MUROS:[rect('W',0,0,.2,5),rect('T',-2,10,2,10.2),rect('P',-2,5,2,5.2),rect('N',0,5.2,.2,10)]});

test('without knowing what carries, every lost pair is reported, as before',()=>{
 assert.deepEqual(names(lostContacts(before,cut,TOL)),['N-W','T-W']);
});
test('a wall cut by another that takes its place keeps its connections: nothing to say',()=>{
 assert.deepEqual(lostContacts(before,cut,TOL,WALLS),[]);
});
test('a wall moved a few centimetres off what it touched is reported, however connected the rest is',()=>{
 const start=geometry({MUROS:[rect('W',0,0,4,.2),rect('C',4,-.1,4.3,.3),rect('X',-1,-.1,5,-.3)]});
 const moved=geometry({MUROS:[rect('W',-.05,0,3.95,.2),rect('C',4,-.1,4.3,.3),rect('X',-1,-.1,5,-.3)]});
 assert.deepEqual(names(lostContacts(start,moved,TOL,WALLS)),['C-W']);
});
test('a gap only partly filled is still a gap',()=>{
 const after=geometry({MUROS:[rect('W',0,0,.2,5),rect('T',-2,10,2,10.2),rect('P',-2,5,2,5.2),rect('N',0,5.2,.2,8)]});
 assert.ok(names(lostContacts(before,after,TOL,WALLS)).includes('T-W'));
});
test('a slab does not bridge: it does not carry what a wall carried',()=>{
 const start=geometry({MUROS:[rect('W',0,0,.2,4),rect('T',-2,4,2,4.2)],LOSA:[rect('S',-2,0,2,4)]});
 const after=geometry({MUROS:[rect('W',0,0,.2,3),rect('T',-2,4,2,4.2)],LOSA:[rect('S',-2,0,2,4)]});
 assert.deepEqual(names(lostContacts(start,after,TOL,WALLS)),['T-W']);
});
test('elements that end up crossing the gap but not filling it along the way do not count',()=>{
 const start=geometry({MUROS:[rect('W',0,0,.2,6),rect('T',-2,6,2,6.2),rect('C',-.5,3,.5,3.2)]});
 const after=geometry({MUROS:[rect('W',0,0,.2,2),rect('T',-2,6,2,6.2),rect('C',-.5,3,.5,3.2)]});
 assert.ok(names(lostContacts(start,after,TOL,WALLS)).includes('T-W'));
});
