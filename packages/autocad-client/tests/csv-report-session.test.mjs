import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureCsvReports, csvTable, writeCsvFile } from '../dist/reports.js';

test('typed report capture isolates concurrent formats and keeps native numbers and text identifiers', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'alba-report-capture-'));
 try {
  const rows = [['muro', 'peso_tf'], ['001', -2.125], ['=M1', 0]];
  const [excel, csv] = await Promise.all([
   captureCsvReports(false, () => writeCsvFile(csvTable(rows), { outputDirectory: directory, fileName: 'excel-only.csv' })),
   captureCsvReports(true, () => writeCsvFile(csvTable(rows), { outputDirectory: directory, fileName: 'both.csv' })),
  ]);
  assert.deepEqual(excel.reports.get(excel.value), rows);
  await assert.rejects(access(excel.value), { code: 'ENOENT' });
  assert.match(await readFile(csv.value, 'utf8'), /001,-2.125/);
  assert.deepEqual(csv.reports.get(csv.value), rows);
  assert.equal(excel.reports.size, 1); assert.equal(csv.reports.size, 1);
 } finally { await rm(directory, { recursive: true, force: true }); }
});
