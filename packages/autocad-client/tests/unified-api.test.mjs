import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../dist/index.js';

test('native drawing, geometry and plot share the automation envelope and error handling', async () => {
  const messages = [];
  const client = new api.AutoCadAutomationClient({
    async send(message) {
      messages.push(message);
      if (message.service === 'drawing') return {ok:true, data:{handle:'ABC'}};
      return {ok:true, data:[]};
    },
  });
  const drawing = new api.CadDrawing(client);
  assert.deepEqual(await drawing.polyline([{x:0,y:0},{x:1,y:0},{x:0,y:1}],true), {handle:'ABC'});
  await new api.CadGeometry(client).getGeometryByLayer({name:'MUROS'});
  await new api.CadPlot(client).getDevices();
  assert.deepEqual(messages.map(m => [m.kind,m.type,m.target,m.service]), [
    ['automation','native','application','drawing'],
    ['automation','native','application','geometry'],
    ['automation','native','application','plot'],
  ]);
  const failed = new api.AutoCadAutomationClient({async send(){return {ok:false,error:'Layer locked',hresult:-1};}});
  await assert.rejects(new api.CadDrawing(failed).line({x:0,y:0},{x:1,y:0}), error => {
    assert.ok(error instanceof api.AutoCadAutomationError);
    assert.equal(error.message,'Layer locked');
    return true;
  });
});

test('removed client entry points are absent instead of retained as compatibility aliases', () => {
  for (const name of ['AutoCadDrawingClient','AutoCadQueryClient','AutoCadDocumentClient','AutoCadPlotClient','AutoCadRealtimeClient','AutoCadBatch']) {
    assert.equal(name in api, false, name);
  }
});

test('document operations use ActiveX objects and methods through the same session', async () => {
  const messages=[];
  const client=new api.AutoCadAutomationClient({async send(message){
    messages.push(message);
    if(message.member==='Documents')return {ok:true,data:{$cad:'object',id:'documents'}};
    if(message.member==='Add')return {ok:true,data:{$cad:'object',id:'new-document'}};
    if(message.member==='Name')return {ok:true,data:'Drawing1.dwg'};
    return {ok:true,data:null};
  }});
  assert.deepEqual(await new api.CadDocuments(client).newDrawing(),{fileName:'Drawing1.dwg'});
  assert.deepEqual(messages.map(m=>[m.type,m.member]),[['get','Documents'],['call','Add'],['get','Name']]);
  assert.ok(messages.every(m=>m.kind==='automation'));
});
