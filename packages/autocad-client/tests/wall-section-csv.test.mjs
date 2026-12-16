import test from 'node:test';
import assert from 'node:assert/strict';
import { Polygon } from '@rolandoauqui99/geometry-ts';
import { wallSectionProperties, wallSectionCsvColumns } from '../dist/analysis.js';
import { wallSectionsCsv, exportWallSectionsCsv } from '../dist/reports.js';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';

const rectangle = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const wall = (polygons, handle = 'A1') => ({
    reference: { handle, type: 'Polyline', points: (polygons[0] ?? []).map(p => ({ ...p, z: 0 })), closed: true, area: 0, length: 0 },
    polygons, contactCount: 2,
});
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance,
    actual + ' != ' + expected);
const options = { analysisId: 'Planta 1', generatedAt: '2026-10-17T12:00:00Z', lengthUnit: 'm', transformationFactor: 6 };
const propertyColumns = wallSectionCsvColumns.filter(key => key !== 'tag');
// The library calls its polar inertia J; the column says what it is.
const libraryMethod = key => key === 'Ip' ? 'J' : key;

test('all exported properties are the values returned by @rolandoauqui99/geometry-ts Polygon', () => {
    const contours = [
        rectangle(0, 0, 4, 2),
        [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 3 }],
    ];
    for (const contour of contours) {
        const polygon = new Polygon(contour);
        const properties = wallSectionProperties(wall([contour]));
        assert.deepEqual(Object.keys(properties), propertyColumns);
        for (const key of propertyColumns) near(properties[key], polygon[libraryMethod(key)]());
    }
});

test('rectangle includes area, centroid, centroidal inertias, spans and shear factors', () => {
    const p = wallSectionProperties(wall([rectangle(0, 0, 4, 2)]));
    near(p.A, 8); near(p.p, 12); near(p.Cx, 2); near(p.Cy, 1);
    near(p.Ix, 8 / 3); near(p.Iy, 32 / 3); near(p.Ip, 40 / 3);
    near(p.rx, Math.sqrt(1 / 3)); near(p.ry, Math.sqrt(4 / 3));
    assert.equal('xSpan' in p, false); assert.equal('ySpan' in p, false);
    near(p.kx, 5 / 6); near(p.ky, 5 / 6);
});

test('overlapping solid contours are united before calling Polygon', () => {
    const p = wallSectionProperties(wall([rectangle(0, 0, 3, 2), rectangle(1, 0, 3, 2)]));
    near(p.A, 8); near(p.p, 12); near(p.Iy, 32 / 3);
});

test('unsupported separate parts and holes fail with the wall handle instead of losing material', () => {
    assert.throws(() => wallSectionProperties(wall([rectangle(0, 0, 2, 2), rectangle(4, 0, 2, 2)], 'M7')),
        /M7.*one connected contour/);
    assert.throws(() => wallSectionProperties(wall([
        rectangle(0, 0, 4, 1), rectangle(0, 3, 4, 1), rectangle(0, 1, 1, 2), rectangle(3, 1, 1, 2),
    ], 'M8')), /M8.*without holes/);
});

test('rotated section reports local centroid and retains the other Polygon properties', () => {
    const angle = Math.PI / 6;
    const contour = rectangle(-2, -1, 4, 2).map(({ x, y }) => ({
        x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle),
    }));
    const polygon = new Polygon(contour);
    const p = wallSectionProperties(wall([contour]));
    for (const key of propertyColumns.filter(key => key !== 'Cx' && key !== 'Cy')) near(p[key], polygon[libraryMethod(key)]());
    near(p.Cx, 2); near(p.Cy, 1);
    assert.ok(!('global' in p) && !('local' in p));
});

test('one CSV contains tags and geometric properties, without bounds or analysis metadata', () => {
    const csv = wallSectionsCsv([wall([rectangle(0, 0, 4, 2)], 'A'), wall([rectangle(0, 0, 2, 2)], 'B')],
        { ...options, tags: { A: 'M10', B: 'M2' } });
    const lines = csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    assert.ok(csv.startsWith('\uFEFFmuro,A,xc,yc,'));
    assert.equal(lines.length, 3);
    assert.equal(lines[0], 'muro,A,xc,yc,Ix,Iy,Ip,rx,ry,p,kx,ky');
    assert.equal(lines[1].split(',')[0], 'M2');
    assert.equal(lines[2].split(',')[0], 'M10');
    assert.equal(Number(lines[1].split(',')[1]), 4);
    assert.equal(Number(lines[2].split(',')[1]), 8);
    for (const line of lines.slice(1)) {
        assert.equal(line.split(',').length, wallSectionCsvColumns.length);
        assert.ok(line.split(',').slice(1).every(value => Number.isFinite(Number(value))));
    }
    assert.ok(!/analysis|generated|transformation|handle|contact|component|hole|global|local|xMin|xMax|yMin|yMax/.test(csv));
});

test('local centroid is independent of translation, including vertical walls', () => {
    const translated = wallSectionProperties(wall([rectangle(150, -80, 4, 2)]));
    near(translated.Cx, 2); near(translated.Cy, 1);
    const vertical = wallSectionProperties(wall([rectangle(150, -80, 2, 4)]));
    near(vertical.Cx, 2); near(vertical.Cy, 1);
});

test('tags are CSV-escaped and missing tags fall back to the wall handle', () => {
    const result = wall([rectangle(0, 0, 4, 2)], 'H1');
    const csv = wallSectionsCsv([result], { ...options, tags: { H1: 'Muro "A", 1' } });
    assert.ok(csv.includes('"Muro ""A"", 1",8,'));
    assert.ok(wallSectionsCsv([result], options).includes('\r\nH1,8,'));
    assert.ok(wallSectionsCsv([result], { ...options, tags: { H1: '=1+1' } }).includes('\r\n\'=1+1,8,'));
});

test('invalid or empty geometry fails before producing CSV', () => {
    assert.throws(() => wallSectionsCsv([wall([])], options), /A1/);
    assert.throws(() => wallSectionsCsv([wall([[{ x: 0, y: 0 }, { x: 1, y: 0 }]])], options), /A1/);
    assert.throws(() => wallSectionProperties(wall([[{ x: 0, y: 0 }, { x: NaN, y: 1 }, { x: 1, y: 0 }]])), /A1/);
});

test('exporter overwrites by default and protects existing files when overwrite is false', async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'alba-section-csv-'));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const outputDirectory = join(temporary, 'nested', 'my analysis');
    const results = [wall([rectangle(0, 0, 4, 2)], 'A'), wall([rectangle(8, 0, 2, 2)], 'B')];
    const report = await exportWallSectionsCsv(results, { ...options, outputDirectory });
    assert.equal(report.wallCount, 2);
    assert.equal(report.analysisId, options.analysisId);
    assert.ok(isAbsolute(report.filePath));
    assert.equal(report.filePath, join(outputDirectory, 'wall-sections-Planta_1.csv'));
    const content = await readFile(report.filePath, 'utf8');
    assert.equal(content, wallSectionsCsv(results, options));
    await assert.rejects(exportWallSectionsCsv(results, { ...options, outputDirectory, overwrite: false }), { code: 'EEXIST' });
    assert.equal(await readFile(report.filePath, 'utf8'), content);
    await exportWallSectionsCsv(results.slice(0, 1), { ...options, outputDirectory });
    assert.equal(await readFile(report.filePath, 'utf8'), wallSectionsCsv(results.slice(0, 1), options));
    const custom = await exportWallSectionsCsv(results, { ...options, outputDirectory, fileName: 'custom.csv' });
    assert.equal(custom.filePath, join(outputDirectory, 'custom.csv'));
});

test('exporter rejects invalid parameters and geometry before creating directories', async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'alba-section-invalid-'));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const outputDirectory = join(temporary, 'should-not-exist');
    const results = [wall([rectangle(0, 0, 4, 2)])];
    await assert.rejects(exportWallSectionsCsv(results, { ...options, outputDirectory: ' ' }), /output directory/);
    await assert.rejects(exportWallSectionsCsv(results, { ...options, outputDirectory, analysisId: '' }), /analysis ID/);
    for (const fileName of ['../escape.csv', '..\\escape.csv', 'not-a-csv.txt', 'CON.csv', 'bad:name.csv']) {
        await assert.rejects(exportWallSectionsCsv(results, { ...options, outputDirectory, fileName }), /basename/);
    }
    await assert.rejects(exportWallSectionsCsv([wall([])], { ...options, outputDirectory }), /A1/);
    await assert.rejects(stat(outputDirectory), { code: 'ENOENT' });
});
