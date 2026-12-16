import { AsyncLocalStorage } from 'node:async_hooks';

import { ReportTable,type ReportRows } from '../ReportTable.js';
export type { ReportRows } from '../ReportTable.js';
interface ReportContext {
    writeFiles: boolean;
    content: Map<string, ReportRows>;
    reports: Map<string, ReportRows>;
}
const sessions = new AsyncLocalStorage<ReportContext>();

/** Retain typed cells for alternate report formats, within this asynchronous run only. */
export function recordReportRows(csv: string, rows: ReportRows): void {
    const session = sessions.getStore();
    if (session) session.content.set(csv, rows.map(row => [...row]));
}

export function csvFilesEnabled(): boolean { return sessions.getStore()?.writeFiles ?? true; }

export function recordReportFile(filePath: string, csv: string): void {
    const session = sessions.getStore();
    if (!session) return;
    const rows = session.content.get(csv);
    if (!rows) throw new Error('Report content must be generated with csvTable to retain typed spreadsheet cells.');
    session.reports.set(filePath, rows);
}

/** Reuse existing report tables without parsing CSV or recalculating engineering results. */
export async function captureCsvReports<T>(writeFiles: boolean, action: () => Promise<T>) {
    return ReportSession.capture(writeFiles,action);
}

/** Report collection is independent of the chosen file format; CSV hooks are legacy adapters. */
export class ReportSession {
  static async capture<T>(writeFiles:boolean,action:()=>Promise<T>){
    const session: ReportContext = { writeFiles, content: new Map(), reports: new Map() };
    const value = await sessions.run(session, action);
    return { value, reports: session.reports };
  }
}

export function recordReportTable(filePath:string,table:ReportTable):void {
    sessions.getStore()?.reports.set(filePath,table.rows);
}
