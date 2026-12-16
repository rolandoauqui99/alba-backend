import {ReportTable,type ReportRows} from './ReportTable.js';
import {recordReportTable,csvFilesEnabled} from './export/CsvReportSession.js';
import {resolveReportFilePath,writeCsvFile,type CsvFileOptions} from './export/CsvFileWriter.js';
import {csvTable} from './utils/csv.js';

/** Publishes typed values directly; Excel-only sessions never need CSV serialization. */
export class ReportPublisher {
  async publish(table:ReportTable,options:CsvFileOptions):Promise<string>{
    const filePath=resolveReportFilePath(options);
    recordReportTable(filePath,table);
    if(csvFilesEnabled())await writeCsvFile(csvTable(table.rows),options);
    return filePath;
  }
}

export function writeReportTable(rows:ReportRows,options:CsvFileOptions):Promise<string>{
  return new ReportPublisher().publish(new ReportTable(rows),options);
}
