import {isAbsolute} from 'node:path';
export interface ProjectReportOptions {
  format: 'xlsx' | 'csv' | 'both';
  /** Exact user-selected workbook destination, required for xlsx/both. */
  excelFilePath?: string;
}

export function validateProjectReports(options?: ProjectReportOptions): void {
  if (!options) return;
  if (!['xlsx', 'csv', 'both'].includes(options.format)) throw new Error('reports.format debe ser xlsx, csv o both.');
  if (options.format !== 'csv' && (!options.excelFilePath?.trim() || !isAbsolute(options.excelFilePath)
    || !options.excelFilePath.toLowerCase().endsWith('.xlsx'))) {
    throw new Error('Define reports.excelFilePath como una ruta absoluta a un archivo .xlsx en 01-files.ts.');
  }
}

