import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { tributaryAreaRows, tributaryAreasCsv, exportTributaryAreasCsv } from '../dist/reports.js';

const cell = (supportHandle, supportTag, area, supportKind = 'wall-x') => ({
    supportHandle, supportTag, area, supportKind, polygon: [],
});
const slab = cells => ({ slabHandle: 'S', slabPolygon: [], slabArea: 0, cells, assignedArea: 0, unassignedArea: 0, warnings: [] });
const result = { slabs: [slab([cell('A', 'M10', 2), cell('B', 'M2', 4)]), slab([cell('A', 'M10', 3)])], warnings: [] };

test('one row per support sums calculated areas across panels and sorts tags numerically', () => {
    assert.deepEqual(tributaryAreaRows(result), [{ tag: 'M2', area: 4 }, { tag: 'M10', area: 5 }]);
    assert.equal(tributaryAreasCsv(result), '\uFEFFmuro,area_tributaria\r\nM2,4\r\nM10,5\r\n');
});

test('same tag on different handles does not merge separate walls; missing tag uses handle', () => {
    const analysis = { slabs: [slab([cell('A', 'M1', 2), cell('B', 'M1', 3), cell('C', null, 1), cell('L', 'D1', 4, 'lintel')])], warnings: [] };
    assert.equal(tributaryAreaRows(analysis).length, 4);
    assert.ok(tributaryAreasCsv(analysis).includes('C,1\r\n'));
    assert.ok(tributaryAreasCsv(analysis).includes('D1,4\r\n'));
});

test('tags are escaped and negative or non-finite areas are rejected', () => {
    const analysis = area => ({ slabs: [slab([cell('A', '=M,"1"', area)])], warnings: [] });
    assert.ok(tributaryAreasCsv(analysis(2)).includes('"\'=M,""1""",2'));
    for (const area of [NaN, Infinity, -1]) assert.throws(() => tributaryAreasCsv(analysis(area)), /A/);
    assert.equal(tributaryAreasCsv({ slabs: [], warnings: [] }), '\uFEFFmuro,area_tributaria\r\n');
});

test('exporter uses the shared writer, requested directory and overwrite option', async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'alba-tributary-csv-'));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const options = { outputDirectory: join(temporary, 'nested'), analysisId: 'planta-01' };
    const report = await exportTributaryAreasCsv(result, options);
    assert.equal(report.supportCount, 2);
    assert.equal(report.filePath, join(options.outputDirectory, 'tributary-areas-planta-01.csv'));
    assert.equal(await readFile(report.filePath, 'utf8'), tributaryAreasCsv(result));
    await assert.rejects(exportTributaryAreasCsv(result, { ...options, overwrite: false }), { code: 'EEXIST' });
    await exportTributaryAreasCsv({ slabs: [], warnings: [] }, options);
    assert.equal(await readFile(report.filePath, 'utf8'), '\uFEFFmuro,area_tributaria\r\n');
    const custom = await exportTributaryAreasCsv(result, { ...options, fileName: 'custom.csv' });
    assert.equal(custom.filePath, join(options.outputDirectory, 'custom.csv'));
});

test('invalid data and unsafe destinations create no output', async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'alba-tributary-invalid-'));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const options = { outputDirectory: join(temporary, 'missing'), analysisId: 'test' };
    await assert.rejects(exportTributaryAreasCsv(result, { ...options, fileName: '../escape.csv' }), /basename/);
    await assert.rejects(exportTributaryAreasCsv(result, { ...options, outputDirectory: '' }), /directory/);
    await assert.rejects(exportTributaryAreasCsv(result, { ...options, analysisId: '' }), /analysis ID/);
    await assert.rejects(exportTributaryAreasCsv({ slabs: [slab([cell('A', 'M1', NaN)])], warnings: [] }, options), /A/);
    await assert.rejects(stat(options.outputDirectory), { code: 'ENOENT' });
});
