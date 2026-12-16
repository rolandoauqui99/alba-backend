import ExcelJS from 'exceljs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ReportRows } from '@app-alba/reporting';
import { CsiWallForcesSheetWriter } from './CsiWallForcesSheetWriter.js';
import { fontOf, inkOn, pageOf, solid, workbookStyle } from './WorkbookStyle.js';

import {validateProjectReports} from '@app-alba/reporting';
export {validateProjectReports,type ProjectReportOptions} from '@app-alba/reporting';

const preparationNames: Record<string, string> = {
  'parametros-analisis': 'Parametros', secciones: 'Secciones', 'areas-tributarias': 'Areas tributarias',
  metrado: 'Metrado', 'centros-masa-detalle': 'CM por muro', 'centros-masa': 'Centros de masa',
  'centros-masa-aportes': 'CM por aporte',
  'metrado-servicio': 'Metrado de servicio', 'axial-primer-nivel': 'Axial primer nivel',
  'rigideces-muros': 'Rigideces de muros', 'centros-rigidez': 'Centros de rigidez',
  'centros-rigidez-detalle': 'CR por muro',
  'fuerzas-sismicas-detalle': 'Fuerzas sismicas', 'torsion-sismica': 'Torsion', 'casos-sismicos': 'Casos sismicos',
  'cortantes-momentos': 'Cortantes y momentos', 'acciones-detalle': 'Acciones por muro',
  'envolvente-muros': 'Envolventes', 'comparacion-motores': 'Comparacion de motores',
};
const detailNames: Record<string, string> = {
  '01-desplazamientos-pisos': 'Despl pisos', '02-desplazamientos-nodos': 'Despl nodos',
  '03-derivas-muros': 'Derivas muros', '04-derivas-maximas-pisos': 'Derivas maximas',
  '05-reacciones-apoyos': 'Reacc apoyos', '06-reacciones-globales': 'Reacc globales',
  '07-resultantes-entrepiso': 'Resultantes piso', '08-muros-extremos': 'Muros extremos',
  '09-dinteles-soleras-extremos': 'Vigas y alfeizares', '10-diagramas-estaciones': 'Diagramas',
  '11-muros-x-dominantes': 'Muros X Ve Me', '12-muros-y-dominantes': 'Muros Y Ve Me',
};

/** All cells are already-calculated, typed report values; this exporter performs no engineering calculations. */
export async function exportProjectWorkbook(options: {
  filePath: string; id: string; summary: ReportRows; reports: ReadonlyMap<string, ReportRows>;
  detailDirectories?: Readonly<Record<string, string>>;
  /** Format of a numeric cell by its column; the value in the cell is never rounded. */
  cellFormat?: (header: string, scientific: boolean) => string;
}): Promise<string> {
  validateProjectReports({ format: 'xlsx', excelFilePath: options.filePath });
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'APP-ALBA'; workbook.title = `Resultados ${options.id}`;
  workbook.created = new Date();
  const used = new Set<string>(), style = workbookStyle();
  const addSheet = (title: string, rows: ReportRows, tabColor = '245579') => {
    if (!rows.length || !rows[0]!.length) throw new Error(`La hoja ${title} no tiene encabezados.`);
    if (rows.length > 1048576 || rows[0]!.length > 16384) throw new Error(`La hoja ${title} supera los limites de Excel.`);
    const stem = title.replace(/[\\/*?:\[\]]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Datos';
    let name = stem; let suffix = 2;
    while (used.has(name.toLowerCase())) { const tail = ` ${suffix++}`; name = stem.slice(0, 31 - tail.length) + tail; }
    used.add(name.toLowerCase());
    const sheet = workbook.addWorksheet(name, { properties: { tabColor: { argb: tabColor } },
      views: [{ ...(style.freeze ? { state: 'frozen' as const, ySplit: 1, xSplit: 1 } : {}), showGridLines: false }] });
    const width = rows[0]!.length;
    if (rows.some(row => row.length !== width)) throw new Error(`La hoja ${title} requiere filas rectangulares.`);
    for (const row of rows) {
      if (row.some(value => typeof value === 'number' && !Number.isFinite(value))) throw new Error(`Valor no finito en ${title}.`);
      sheet.addRow([...row]);
    }
    sheet.eachRow((row, index) => {
      row.font = fontOf(style);
      row.alignment = { vertical: 'middle' };
      row.eachCell(cell => {
        if (index === 1) {
          cell.fill = solid(style.header);
          cell.font = fontOf(style, { bold: true, color: { argb: inkOn(style.header) } });
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        } else {
          if (index % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F0F5F8' } };
          cell.alignment = { vertical: 'middle', horizontal: typeof cell.value === 'number' ? 'right' : 'left' };
          if (typeof cell.value === 'number') {
            const header = String(rows[0]![Number(cell.col) - 1]);
            const scientific = /_rad|flexibilidad/.test(header) || (cell.value !== 0 && Math.abs(cell.value) < 0.001);
            if (options.cellFormat) cell.numFmt = options.cellFormat(header, scientific);
            else cell.numFmt = scientific || /deriva/.test(header) ? '0.000000E+00' : '#,##0.000';
          }
        }
      });
    });
    sheet.getRow(1).height = 38;
    sheet.columns.forEach((column, index) => {
      const lengths = rows.slice(0, 100).map(row => String(row[index] ?? '').length);
      column.width = Math.min(36, Math.max(13, ...lengths.map(length => length + 2)));
    });
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      let lines = 1;
      row.eachCell(cell => {
        if (typeof cell.value === 'string') {
          const available = sheet.getColumn(Number(cell.col)).width! - 2;
          lines = Math.max(lines, ...cell.value.split('\n').map(line => Math.ceil(line.length / available)));
          cell.alignment = { ...cell.alignment, wrapText: true };
        }
      });
      row.height = Math.min(400, Math.max(18, lines * 14));
    });
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: width } };
    sheet.pageSetup = { ...pageOf(style), printTitlesRow: '1:1' };
    return sheet;
  };
  addSheet('Resumen', options.summary);
  const index = addSheet('Indice', [['hoja', 'contenido', 'filas']]);
  const ordered = [...options.reports].map(([path, rows]) => {
    const base = basename(path, '.csv');
    const key = base.startsWith(`${options.id}-`) ? base.slice(options.id.length + 1) : base;
    const engine = Object.entries(options.detailDirectories ?? {}).find(([, directory]) => resolve(dirname(path)).toLowerCase() === resolve(directory).toLowerCase())?.[0];
    const title = engine && detailNames[key] ? `${engine.toUpperCase()} ${detailNames[key]}` : preparationNames[key] ?? key;
    const order = Object.keys(preparationNames).indexOf(key);
    return { rows, title, order: order < 0 ? 100 : order, engine, key };
  }).sort((a, b) => a.order - b.order || (a.engine ?? '').localeCompare(b.engine ?? ''));
  for (const item of ordered) {
    // Omit empty optional reports, retaining all rows of the populated tables.
    if (item.rows.length <= 1) continue;
    const sheet = addSheet(item.title, item.rows, item.engine ? 'B57425' : '245579');
    if(['etabs','sap2000'].includes(item.engine??'')&&/^1[12]-muros-[xy]-dominantes$/.test(item.key))new CsiWallForcesSheetWriter().write(sheet,item.rows,options.cellFormat);
    const row = index.addRow([{ text: sheet.name, hyperlink: `#'${sheet.name.replaceAll("'", "''")}'!A1` }, item.title, item.rows.length - 1]);
    row.font = fontOf(style); row.getCell(1).font = fontOf(style, { color: { argb: '1E6594' }, underline: true });
  }
  index.getColumn(1).width = 34; index.getColumn(2).width = 36; index.getColumn(3).width = 14;
  index.autoFilter = { from: 'A1', to: `C${index.rowCount}` };
  const filePath = resolve(options.filePath);
  await mkdir(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await workbook.xlsx.writeFile(temporary);
    await rename(temporary, filePath);
  } catch (error) {
    throw new Error(`No se pudo guardar el Excel en ${filePath}. Si esta abierto, cierralo y vuelve a ejecutar.`, { cause: error });
  } finally { await rm(temporary, { force: true }); }
  return filePath;
}
