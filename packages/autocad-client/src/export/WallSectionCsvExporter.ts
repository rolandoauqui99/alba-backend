import {writeReportTable} from '@app-alba/reporting';
import { wallSectionRows, type WallSectionCsvOptions } from '../analysis/WallSectionCsv.js';
import type { WallFusionResult } from '../analysis/WallFusionService.js';

export interface ExportWallSectionsCsvOptions extends WallSectionCsvOptions {
    /** Required destination directory. Relative paths resolve from process.cwd(). */
    outputDirectory: string;
    /** Optional CSV basename, without directory components. */
    fileName?: string;
    /** Replace an existing CSV. Defaults to true. */
    overwrite?: boolean;
}

export interface ExportWallSectionsCsvResult {
    filePath: string;
    wallCount: number;
    analysisId: string;
}

/** Export every wall from one analysis into a single CSV, without requiring a live CAD session. */
export async function exportWallSectionsCsv(
    results: readonly WallFusionResult[],
    options: ExportWallSectionsCsvOptions,
): Promise<ExportWallSectionsCsvResult> {
    if (!options.outputDirectory.trim()) throw new Error('An output directory is required.');
    if (!options.analysisId.trim()) throw new Error('An analysis ID is required to name the CSV.');
    const safeId = options.analysisId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
    const fileName = options.fileName ?? `wall-sections-${safeId}.csv`;
    // Validate and calculate the entire report before creating any directory/file.
    const rows = wallSectionRows(results, options);
    const filePath = await writeReportTable(rows, { ...options, fileName });
    return { filePath, wallCount: results.length, analysisId: options.analysisId };
}
