import { recordReportFile, csvFilesEnabled } from './CsvReportSession.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export interface CsvFileOptions {
    outputDirectory: string;
    fileName: string;
    /** Replace existing files by default. */
    overwrite?: boolean;
}

/** Shared storage for CSV exports; the caller provides already calculated content. */
export function resolveReportFilePath(options:CsvFileOptions):string {
    if (!options.outputDirectory.trim()) throw new Error('An output directory is required.');
    if (!options.fileName.toLowerCase().endsWith('.csv') || /[<>:"/\\|?*\x00-\x1f]/.test(options.fileName)
        || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(options.fileName)) {
        throw new Error('fileName must be a valid CSV basename without directory components.');
    }
    const outputDirectory = resolve(options.outputDirectory);
    const filePath = resolve(outputDirectory, options.fileName);
    return filePath;
}

export async function writeCsvFile(csv: string, options: CsvFileOptions): Promise<string> {
    const filePath=resolveReportFilePath(options);
    recordReportFile(filePath, csv);
    if (!csvFilesEnabled()) return filePath;
    await mkdir(resolve(options.outputDirectory), { recursive: true });
    await writeFile(filePath, csv, { encoding: 'utf8', flag: options.overwrite === false ? 'wx' : 'w' });
    return filePath;
}
