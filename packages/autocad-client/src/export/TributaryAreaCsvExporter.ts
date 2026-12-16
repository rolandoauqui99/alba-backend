import type { TributaryAnalysisResult } from '../analysis/tributary/types.js';
import { csvTable } from '../utils/csv.js';
import {writeReportTable} from '@app-alba/reporting';
import { compareWallTags } from '../utils/compareWallTags.js';

export interface ExportTributaryAreasCsvOptions {
    outputDirectory: string;
    analysisId: string;
    fileName?: string;
    overwrite?: boolean;
    lengthScale?: number;
    lengthUnit?: string;
}

export interface TributaryAreaCsvRow {
    tag: string;
    area: number;
}

/** Sum existing calculated cell areas per support across all panels; never recompute geometry. */
export function tributaryAreaRows(result: TributaryAnalysisResult): TributaryAreaCsvRow[] {
    const supports = new Map<string, { tag: string | null; area: number; category: number }>();
    for (const slab of result.slabs) {
        for (const cell of slab.cells) {
            if (!Number.isFinite(cell.area) || cell.area < 0) {
                throw new Error(`Invalid tributary area for support ${cell.supportHandle}.`);
            }
            const previous = supports.get(cell.supportHandle);
            const area = (previous?.area ?? 0) + cell.area;
            if (!Number.isFinite(area)) throw new Error(`Invalid total area for support ${cell.supportHandle}.`);
            supports.set(cell.supportHandle, { tag: cell.supportTag || previous?.tag || null, area,
                category: cell.supportKind === 'wall-x' ? 0 : cell.supportKind === 'wall-y' ? 1 : 2 });
        }
    }
    return [...supports].sort(([ha, a], [hb, b]) => a.category - b.category || compareWallTags(a.tag ?? ha, b.tag ?? hb)
        || ha.localeCompare(hb)).map(([handle, row]) => ({ tag: row.tag ?? handle, area: row.area }));
}

export function tributaryAreasCsv(result: TributaryAnalysisResult): string {
    return csvTable([['muro', 'area_tributaria'], ...tributaryAreaRows(result).map(row => [row.tag, row.area])]);
}

/** One CSV with total tributary area for every support in a calculated analysis. */
export async function exportTributaryAreasCsv(result: TributaryAnalysisResult, options: ExportTributaryAreasCsvOptions) {
    if (!options.analysisId.trim()) throw new Error('An analysis ID is required to name the CSV.');
    const safeId = options.analysisId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
    const rows = tributaryAreaRows(result);
    const scale = options.lengthScale ?? 1;
    if (!(scale > 0) || !Number.isFinite(scale)) throw new Error('lengthScale must be positive and finite.');
    const table = [['muro', options.lengthUnit ? `area_tributaria_${options.lengthUnit}2` : 'area_tributaria'], ...rows.map(row => [row.tag, row.area * scale ** 2])];
    const filePath = await writeReportTable(table, { ...options, fileName: options.fileName ?? `tributary-areas-${safeId}.csv` });
    return { filePath, supportCount: rows.length, analysisId: options.analysisId };
}
