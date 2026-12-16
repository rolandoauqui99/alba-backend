import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { exportProjectWorkbook } from '../dist/results/ProjectWorkbookExporter.js';

test('cells keep the full number; only their format follows the project', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alba-cells-'));
  try {
    const filePath = join(directory, 'r.xlsx');
    const reports = new Map([['resumen-muros', [['muro', 'Ve', 'deriva'], ['M1', 12.3456789, 0.00123456], ['M2', 9.21e-9, 0.002]]]]);
    await exportProjectWorkbook({ filePath, id: 'P', summary: [['indicador', 'valor'], ['Proyecto', 'P']], reports,
      cellFormat: (header, scientific) => scientific ? '0.0E+00' : header === 'deriva' ? '0.00000' : '0.0' });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const sheet = workbook.worksheets.find((item) => { const first = item.getRow(1).getCell(1).value; return first === 'muro'; });
    assert.ok(sheet, 'the report is in the workbook');
    assert.equal(sheet.getRow(2).getCell(2).value, 12.3456789);
    assert.equal(sheet.getRow(2).getCell(2).numFmt, '0.0');
    assert.equal(sheet.getRow(2).getCell(3).value, 0.00123456);
    assert.equal(sheet.getRow(2).getCell(3).numFmt, '0.00000');
    assert.equal(sheet.getRow(3).getCell(2).value, 9.21e-9);
    assert.equal(sheet.getRow(3).getCell(2).numFmt, '0.0E+00');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
