import test from 'node:test';import assert from 'node:assert/strict';
import {resizedView,unitsPerPixel} from '../dist/index.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);
const screen=(point,box,size)=>{const p=unitsPerPixel(box,size);return {x:(point.x-box.x)/p+(size.width-box.width/p)/2,y:(point.y-box.y)/p+(size.height-box.height/p)/2};};
test('a view of another size keeps its scale, and what was on screen stays in place',()=>{
 const box={x:-2,y:-20,width:24,height:25},before={width:1100,height:750},after={width:900,height:400},point={x:5,y:-12};
 const next=resizedView(box,before,after);
 near(unitsPerPixel(next,after),unitsPerPixel(box,before));
 const a=screen(point,box,before),b=screen(point,next,after);near(a.x,b.x);near(a.y,b.y);
 const back=resizedView(next,after,before);near(unitsPerPixel(back,before),unitsPerPixel(box,before));near(screen(point,back,before).y,a.y);
});
test('a collapsed or unmeasured view leaves the box as it was',()=>{const box={x:0,y:0,width:10,height:20};assert.equal(resizedView(box,{width:0,height:0},{width:800,height:600}),box);assert.equal(resizedView(box,{width:800,height:600},{width:0,height:0}),box);assert.equal(unitsPerPixel(box,undefined),undefined);});

test('a view whose left or top edge moves keeps every point on its pixel of the screen',()=>{
 const box={x:0,y:0,width:20,height:10},before={left:300,top:50,width:800,height:400},after={left:200,top:90,width:900,height:360},point={x:6,y:3};
 const next=resizedView(box,before,after);
 const onScreen=(b,s)=>{const p=unitsPerPixel(b,s);return {x:s.left+(point.x-b.x)/p+(s.width-b.width/p)/2,y:s.top+(point.y-b.y)/p+(s.height-b.height/p)/2};};
 const a=onScreen(box,before),b=onScreen(next,after);near(a.x,b.x);near(a.y,b.y);near(unitsPerPixel(next,after),unitsPerPixel(box,before));
});
