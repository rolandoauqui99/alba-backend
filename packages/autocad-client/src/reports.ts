/** Optional CSV/report adapters; loaded only by explicit imports. */
export { csvTable, compactCsvRows } from './utils/csv.js';
export { writeCsvFile } from './export/CsvFileWriter.js';
export type { CsvFileOptions } from './export/CsvFileWriter.js';
export { wallSectionProperties, wallSectionsCsv, wallSectionCsvColumns } from './analysis/WallSectionCsv.js';
export type { WallSectionCsvOptions, WallSectionProperties } from './analysis/WallSectionCsv.js';
export { exportWallSectionsCsv } from './export/WallSectionCsvExporter.js';
export type { ExportWallSectionsCsvOptions, ExportWallSectionsCsvResult } from './export/WallSectionCsvExporter.js';
export { exportTributaryAreasCsv, tributaryAreasCsv, tributaryAreaRows } from './export/TributaryAreaCsvExporter.js';
export type { ExportTributaryAreasCsvOptions, TributaryAreaCsvRow } from './export/TributaryAreaCsvExporter.js';
export { captureCsvReports, csvFilesEnabled, type ReportRows } from './export/CsvReportSession.js';
