import {nativeSession} from './helpers/nativeSession.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CadDrawing, HatchPatterns } from '../dist/index.js';
import { TributaryAreaDrawer } from '../dist/analysis.js';

const rectangle = x => [{ x, y: 0 }, { x: x + 4, y: 0 }, { x: x + 4, y: 2 }, { x, y: 2 }];
const result = { slabs: [{ cells: [0, 5, 10].map((x, i) => ({
    supportTag: 'M' + i, supportHandle: String(i), supportKind: 'wall-x', polygon: rectangle(x), area: 8,
})) }], warnings: [] };

function fixture() {
    const calls = [];
    const drawing = Object.fromEntries(['createLayer', 'hatch', 'polyline', 'text', 'defineBlock', 'insertBlock'].map(method => [method,
        async (...args) => { calls.push([method, ...args]); return { handle: 'entity' }; },
    ]));
    return { calls, drawing };
}

test('nested hatch options cycle ACI colors, preserve offsets and draw before boundaries and labels', async () => {
    const { calls, drawing } = fixture();
    await TributaryAreaDrawer.draw(drawing, result, {
        position: { offsetX: 20, offsetY: -10 },
        boundary: { layer: 'BOUNDARY', colorIndex: 7 },
        labels: { enabled: true, showSupportTag: false, unit: 'm²', decimals: 2, height: 0.08 },
        hatch: { enabled: true, layer: 'FILLS', pattern: HatchPatterns.ANSI31, colors: [1, 3], scale: 0.5, angleDegrees: 45 },
    });
    const hatches = calls.filter(call => call[0] === 'hatch');
    assert.equal(hatches.length, 3);
    assert.deepEqual(hatches.map(call => call[4].colorIndex), [1, 3, 1]);
    assert.deepEqual(hatches[0], ['hatch', rectangle(0).map(p => ({ x: p.x + 20, y: p.y - 10, z: 0 })),
        'ANSI31', 0.5, { layer: 'FILLS', colorIndex: 1, angle: Math.PI / 4 }]);
    assert.ok(calls.findIndex(call => call[0] === 'hatch') < calls.findIndex(call => call[0] === 'polyline'));
    assert.ok(calls.findIndex(call => call[0] === 'polyline') < calls.findIndex(call => call[0] === 'text'));
    assert.equal(calls.find(call => call[0] === 'text')[3], '8.00 m²');
});

test('all areas of a support are one hatch across panels, with one color regardless of tags or cell order', async () => {
    const cell = (handle, tag, x) => ({
        supportHandle: handle, supportTag: tag, supportKind: 'wall-x', polygon: rectangle(x), area: 8,
    });
    const slabs = [
        { cells: [cell('B', 'M1X', 0), cell('A', 'M1X', 5), cell('B', null, 10)] },
        { cells: [cell('A', null, 15), cell('B', 'M1X', 20)] },
    ];
    for (const panels of [slabs, [...slabs].reverse().map(slab => ({ cells: [...slab.cells].reverse() }))]) {
        const { calls, drawing } = fixture();
        await TributaryAreaDrawer.draw(drawing, { slabs: panels, warnings: [] }, {
            hatch: { enabled: true, colors: [2, 4] }, boundary: { enabled: false },
        });
        const cells = panels.flatMap(slab => slab.cells);
        const hatches = calls.filter(call => call[0] === 'hatch');
        assert.equal(hatches.length, 2, 'one hatch per support');
        for (const handle of ['A', 'B']) {
            const call = hatches.find(entry => entry[4].colorIndex === (handle === 'A' ? 2 : 4));
            const loops = cells.filter(cell => cell.supportHandle === handle).map(cell => cell.polygon.map(point => ({ ...point, z: 0 })));
            assert.deepEqual(call[1], loops, handle);
        }
    }
});

test('hatch and outlines can be independently disabled and solid fill is the default', async () => {
    const first = fixture();
    await TributaryAreaDrawer.draw(first.drawing, result, { hatch: { enabled: true }, boundary: { enabled: false } });
    assert.equal(first.calls.filter(call => call[0] === 'hatch').length, 3);
    assert.equal(first.calls.find(call => call[0] === 'hatch')[2], 'SOLID');
    assert.ok(!first.calls.some(call => call[0] === 'polyline' || call[0] === 'text'));
    const second = fixture();
    await TributaryAreaDrawer.draw(second.drawing, result, { hatch: { enabled: false } });
    assert.ok(!second.calls.some(call => call[0] === 'hatch'));
    assert.equal(second.calls.filter(call => call[0] === 'polyline').length, 3);
});

test('invalid hatch options fail before drawing and AutoCAD errors are surfaced', async () => {
    for (const hatch of [{ colors: [] }, { colors: [256] }, { colors: [1.5] }, { scale: 0 }, { angleDegrees: NaN }, { pattern: '' }]) {
        const { calls, drawing } = fixture();
        await assert.rejects(TributaryAreaDrawer.draw(drawing, result, { hatch: { ...hatch, enabled: true } }));
        assert.deepEqual(calls, []);
    }
    let message;
    const client = new CadDrawing(nativeSession({ send: async value => { message = value; return { ok: true }; } }));
    await client.hatch(rectangle(0), HatchPatterns.DOTS, 2, { colorIndex: 5, angle: 0.4, layer: 'FILLS' });
    assert.equal(message.colorIndex, 5);
    assert.equal(message.angle, 0.4);
    assert.equal(message.pattern, 'DOTS');
    const failing = new CadDrawing(nativeSession({ send: async () => ({ ok: false, error: 'Unknown pattern' }) }));
    await assert.rejects(failing.hatch(rectangle(0), 'MISSING_PATTERN'), /Unknown pattern/);
});

test('plan outlines use selected layers, retain open edges and share the exact area offset', async () => {
    const polygon = {handle:'A',type:'Polyline',closed:true,points:rectangle(0),area:8,length:12,tag:'M1X',xdata:{source:'original'}};
    const line = {handle:'B',type:'Line',closed:false,points:[{x:1,y:1,z:2},{x:2,y:1,z:2}],area:0,length:1,tag:'D1'};
    const snapshot=structuredClone({polygon,line,result});
    const reads=[];
    const query={getGeometryByLayer:async layer=>{reads.push(layer);return layer==='MUROS_X'?[polygon]:[polygon,line];}};
    const {calls,drawing}=fixture();
    await TributaryAreaDrawer.draw(drawing,result,{
        position:{offsetX:20,offsetY:-10},boundary:{enabled:false},
        hatch:{enabled:true},labels:{enabled:true},
        plan:{enabled:true,layers:[{name:'MUROS_X'},'DINTELES',' muros_x ']},
    },query);
    assert.deepEqual(reads,['MUROS_X','DINTELES']);
    const outlines=calls.filter(call=>call[0]==='polyline');
    assert.deepEqual(outlines,[
        ['polyline',polygon.points.map(p=>({x:p.x+20,y:p.y-10,z:0})),true,{layer:'MUROS_X'}],
        ['polyline',line.points.map(p=>({x:p.x+20,y:p.y-10,z:p.z})),false,{layer:'DINTELES'}],
    ]);
    assert.equal(calls.some(call=>call[0]==='defineBlock'||call[0]==='insertBlock'),false);
    assert.equal(calls.some(call=>call[0]==='createLayer'&&['MUROS_X','DINTELES'].includes(call[1])),false);
    assert.ok(calls.findIndex(call=>call[0]==='polyline')>calls.findIndex(call=>call[0]==='hatch'));
    assert.ok(calls.findIndex(call=>call[0]==='text')>calls.findIndex(call=>call[0]==='polyline'));
    assert.deepEqual({polygon,line,result},snapshot);
});

test('disabled plan performs no query and malformed plan fails before creating any drawing',async()=>{
    const query={getGeometryByLayer:async()=>{throw new Error('Unselected plan read');}};
    const disabled=fixture();
    await TributaryAreaDrawer.draw(disabled.drawing,result,{boundary:{enabled:false},plan:{enabled:false}},query);
    assert.deepEqual(disabled.calls,[]);
    for(const plan of [{enabled:true,layers:[]},{enabled:true,layers:['']},{enabled:true,layers:['X']}]){
        const {calls,drawing}=fixture();
        await assert.rejects(TributaryAreaDrawer.draw(drawing,result,{plan}));
        assert.deepEqual(calls,[]);
    }
});
