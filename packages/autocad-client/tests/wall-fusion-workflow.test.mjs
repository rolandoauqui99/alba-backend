import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WallFusionWorkflow, WallFusionService } from '../dist/analysis.js';
import { wallSectionsCsv } from '../dist/reports.js';

const rectangle = (handle, x, y, w, h) => ({
    handle, type: 'Polyline', closed: true, area: w * h, length: 2 * (w + h),
    points: [{ x, y, z: 0 }, { x: x + w, y, z: 0 }, { x: x + w, y: y + h, z: 0 }, { x, y: y + h, z: 0 }],
});
const limiter = (thickness, length) => Math.min(length / 2, 6 * thickness);

async function fixture(t) {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'alba-fusion-xy-'));
    t.after(() => rm(outputDirectory, { recursive: true, force: true }));
    const wallsX = [rectangle('X1', 0, 0, 4, 0.2)];
    const wallsY = [rectangle('Y1', 8, 0, 0.2, 4)];
    const reads = { x: 0, y: 0, ends: 0, tags: [] };
    const selector = (key, data) => ({ resolve: async () => { reads[key]++; return data; } });
    const sources = {
        mainWalls: selector('x', wallsX), transverseWalls: selector('y', wallsY),
        endElements: selector('ends', []), output: 'OUTPUT',
    };
    const query = { getTagsByHandles: async handles => { reads.tags.push(handles); return { X1: 'MX1', Y1: 'MY1' }; } };
    const polylines = [], layers = [];
    const drawing = {
        createLayer: async (...args) => { layers.push(args); },
        polyline: async (...args) => { polylines.push(args); },
    };
    const options = { sources, outputDirectory, analysisId: 'XY', lengthUnit: 'm', transformationFactor: 6, lengthLimiter: limiter };
    return { outputDirectory, wallsX, wallsY, reads, query, drawing, polylines, layers, options };
}

test('both directions reuse fusion logic, read geometry once and export one combined CSV', async t => {
    const f = await fixture(t);
    const report = await WallFusionWorkflow.run(f.query, f.drawing, { ...f.options, directions: 'both', draw: false });
    const expected = [
        ...WallFusionService.fuseAllWithEndSections(f.wallsX, f.wallsY, [], new Set(), limiter, 6),
        ...WallFusionService.fuseAllWithEndSections(f.wallsY, f.wallsX, [], new Set(), limiter, 6),
    ];
    assert.deepEqual(report.results, expected);
    assert.equal(report.wallCount, 2);
    assert.deepEqual(f.reads, { x: 1, y: 1, ends: 1, tags: [['X1', 'Y1']] });
    assert.deepEqual(await readdir(f.outputDirectory), ['wall-sections-XY.csv']);
    const content = await readFile(report.filePath, 'utf8');
    assert.equal(content, wallSectionsCsv(expected, { ...f.options, generatedAt: '', tags: { X1: 'MX1', Y1: 'MY1' } }));
    assert.equal(content.trimEnd().split('\r\n').length, 3);
    assert.equal(f.polylines.length, 0);
});

test('single direction retains existing behavior and both directions have independent drawing positions', async t => {
    const f = await fixture(t);
    const single = await WallFusionWorkflow.run(f.query, f.drawing, { ...f.options, draw: false });
    assert.deepEqual(single.results.map(r => r.reference.handle), ['X1']);
    const report = await WallFusionWorkflow.run(f.query, f.drawing, {
        ...f.options, directions: 'both', drawOptions: { offsetX: 2, offsetY: -10, layer: 'X', layerColorIndex: 3 },
        reverseDrawOptions: { offsetX: 20, offsetY: -30, layer: 'Y', layerColorIndex: 4 },
    });
    assert.deepEqual(f.layers, [['X', 3], ['Y', 4]]);
    const [first, second] = f.polylines;
    assert.equal(first[0][0].x, report.results[0].polygons[0][0].x + 2);
    assert.equal(first[0][0].y, report.results[0].polygons[0][0].y - 10);
    assert.equal(second[0][0].x, report.results[1].polygons[0][0].x + 20);
    assert.equal(second[0][0].y, report.results[1].polygons[0][0].y - 30);
});

test('overlapping source sets fail before exporting or drawing duplicate walls', async t => {
    const f = await fixture(t);
    f.options.sources.transverseWalls = f.options.sources.mainWalls;
    await assert.rejects(WallFusionWorkflow.run(f.query, f.drawing, { ...f.options, directions: 'both' }), /X1.*ambas direcciones/);
    assert.deepEqual(await readdir(f.outputDirectory), []);
    assert.equal(f.polylines.length, 0);
});

test('calculation and drawing work without output directories or CSV options', async t => {
    const f = await fixture(t);
    const options = { sources: f.sources ?? f.options.sources, transformationFactor: 6, lengthLimiter: limiter, directions: 'both' };
    const calculation = await WallFusionWorkflow.calculate(f.query, options);
    assert.equal(calculation.results.length, 2);
    assert.deepEqual(await readdir(f.outputDirectory), []);
    assert.equal(f.polylines.length, 0);
    const run = await WallFusionWorkflow.run(f.query, f.drawing, options);
    assert.equal(run.report, undefined);
    assert.equal(run.filePath, undefined);
    assert.equal(f.polylines.length, 2);
    assert.deepEqual(await readdir(f.outputDirectory), []);
});

test('new explicit export settings publish a report without requiring drawing', async t => {
    const f = await fixture(t);
    const run = await WallFusionWorkflow.run(f.query, f.drawing, {
        sources: f.options.sources, transformationFactor: 6, lengthLimiter: limiter, draw: false,
        export: { outputDirectory: f.outputDirectory, analysisId: 'explicit', lengthUnit: 'm' },
    });
    assert.equal(run.report.filePath, run.filePath);
    assert.deepEqual(await readdir(f.outputDirectory), ['wall-sections-explicit.csv']);
    assert.equal(f.polylines.length, 0);
});
