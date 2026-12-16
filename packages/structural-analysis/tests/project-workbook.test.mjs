import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportProjectWorkbook } from '../dist/index.js';

test('workbook preserves signed typed values, identifiers, sheet navigation and readable report settings', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'alba-workbook-'));
 try {
  const filePath = join(directory, 'informe.xlsx');
  const reports = new Map([
   [join(directory, 'ALBA-secciones.csv'), [['muro', 'A_m2'], ['001', 0.000012345], ['=M1', 2]]],
   [join(directory, 'ALBA-rigideces-muros.csv'), [['muro', 'K_tf/m'], ['M1X', 123.456789]]],
   [join(directory, 'ALBA-casos-sismicos.csv'), [['caso', 'factor']]],
   [join(directory, 'etabs', '08-muros-extremos.csv'), [['caso', 'muro', 'M3_tf-m'], ['SX', 'M1X', -42.123456]]],
   [join(directory, 'sap', '08-muros-extremos.csv'), [['caso', 'muro', 'M3_tf-m'], ['SX', 'M1X', -41]]],
  ]);
  await exportProjectWorkbook({ filePath, id: 'ALBA', reports, summary: [['indicador', 'valor'], ['Peso', 12.5]],
   detailDirectories: { etabs: join(directory, 'etabs'), sap2000: join(directory, 'sap') } });
  const book = new ExcelJS.Workbook(); await book.xlsx.readFile(filePath);
  assert.deepEqual(book.worksheets.slice(0, 2).map(s => s.name), ['Resumen', 'Indice']);
  const sections = book.getWorksheet('Secciones');
  assert.equal(sections.getCell('A2').value, '001');
  assert.equal(sections.getCell('A3').value, '=M1');
  assert.equal(sections.getCell('A3').type, ExcelJS.ValueType.String);
  assert.equal(sections.getCell('B2').value, 0.000012345);
  assert.equal(sections.views[0].ySplit, 1); assert.equal(sections.views[0].showGridLines, false);
  assert.ok(sections.autoFilter); assert.ok(sections.getColumn(2).width >= 13);
  assert.equal(book.getWorksheet('ETABS Muros extremos').getCell('C2').value, -42.123456);
  assert.equal(book.getWorksheet('SAP2000 Muros extremos').getCell('C2').value, -41);
  assert.ok(book.getWorksheet('Indice').getCell('A2').value.hyperlink.startsWith('#'));
  assert.equal(book.getWorksheet('Casos sismicos'), undefined);
  // Replacing the report removes sheets belonging to a previous analysis.
  await exportProjectWorkbook({ filePath, id: 'ALBA', reports: new Map(), summary: [['estado'], ['Preparacion']] });
  const replaced = new ExcelJS.Workbook(); await replaced.xlsx.readFile(filePath);
  assert.deepEqual(replaced.worksheets.map(s => s.name), ['Resumen', 'Indice']);
  const contents = await readFile(filePath);
  await assert.rejects(exportProjectWorkbook({ filePath, id: 'ALBA', reports: new Map(), summary: [['valor'], [NaN]] }), /no finito/);
  assert.deepEqual(await readFile(filePath), contents);
  await assert.rejects(exportProjectWorkbook({ filePath: join(directory, 'informe.csv'), id: 'ALBA', reports, summary: [['valor']] }), /xlsx/);
  assert.deepEqual(await readdir(directory), ['informe.xlsx']);
 } finally { await rm(directory, { recursive: true, force: true }); }
});
