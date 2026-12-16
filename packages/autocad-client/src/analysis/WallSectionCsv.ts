import { csvTable } from '../utils/csv.js';
import { compareWallTags } from '../utils/compareWallTags.js';
import type { WallFusionResult } from './WallFusionService.js';
import { wallSectionProperties, wallSectionCsvColumns } from '@app-alba/analysis-core';
export { wallSectionProperties, wallSectionCsvColumns } from '@app-alba/analysis-core';
export type { WallSectionProperties } from '@app-alba/analysis-core';

export interface WallSectionCsvOptions {
    analysisId: string;
    generatedAt: string;
    /** Output label; lengthScale defaults to 1 (retain the input coordinate units). */
    lengthUnit: string;
    transformationFactor: number;
    tags?: Readonly<Record<string, string | null>>;
    /** Optional common plan origin; omitted retains the traditional section-local centroid. */
    coordinateOrigin?: { x: number; y: number };
    /** Output length per input length, applied to each property's dimensional power. */
    lengthScale?: number;
    includeUnits?: boolean;
}

/** One CSV for all walls: tag and geometric results, without analysis metadata. */
export function wallSectionRows(results: readonly WallFusionResult[], options: WallSectionCsvOptions): (string|number)[][] {
    const sorted = [...results].sort((a, b) => compareWallTags(options.tags?.[a.reference.handle] ?? a.reference.handle,
        options.tags?.[b.reference.handle] ?? b.reference.handle)
        || a.reference.handle.localeCompare(b.reference.handle));
    const scale = options.lengthScale ?? 1;
    if (!(scale > 0) || !Number.isFinite(scale)) throw new Error('lengthScale must be positive and finite.');
    const powers = { A: 2, Cx: 1, Cy: 1, Ix: 4, Iy: 4, Ip: 4, rx: 1, ry: 1, p: 1, kx: 0, ky: 0 };
    const rows = sorted.map(result => {
        const properties = wallSectionProperties(result, options.coordinateOrigin);
        return wallSectionCsvColumns.map(key => {
            if (key === 'tag') return options.tags?.[result.reference.handle] || result.reference.handle;
            return properties[key] * scale ** powers[key];
        });
    });
    const names = { tag: 'muro', Cx: 'xc', Cy: 'yc' };
    const headers = wallSectionCsvColumns.map(key => {
        const name = key in names ? names[key as keyof typeof names] : key;
        return key === 'tag' || !options.includeUnits || powers[key] === 0 ? name
            : `${name}_${options.lengthUnit}${powers[key] === 1 ? '' : powers[key]}`;
    });
    return [headers, ...rows];
}

/** CSV compatibility adapter; publishers consume rows without encoding. */
export function wallSectionsCsv(...args:Parameters<typeof wallSectionRows>):string { return csvTable(wallSectionRows(...args)); }
