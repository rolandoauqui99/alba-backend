import { WallFusionCalculator, type GeometryQuery, type WallFusionCalculationOptions, type WallFusionCalculation } from '@app-alba/analysis-core';
import type { CadDrawing } from 'cad-ts';
import { WallFusionDrawer, type DrawFusionOptions } from './WallFusionDrawer.js';
import type { WallFusionSources } from './WallFusionLayers.js';
import type { ExportWallSectionsCsvOptions, ExportWallSectionsCsvResult } from '../export/WallSectionCsvExporter.js';

export interface WallFusionWorkflowOptions extends Omit<WallFusionCalculationOptions, 'sources'> {
    sources: WallFusionSources;
    draw?: boolean;
    drawOptions?: Partial<DrawFusionOptions>;
    reverseDrawOptions?: Partial<DrawFusionOptions>;
    /** Explicit optional report destination. Calculation and drawing do not require it. */
    export?: Omit<ExportWallSectionsCsvOptions, 'tags' | 'generatedAt' | 'transformationFactor'>;
    /** @deprecated Move reporting options to export. Providing this field explicitly requests a legacy CSV. */
    outputDirectory?: string;
    /** @deprecated Use export.analysisId. */
    analysisId?: string;
    /** @deprecated Use export.lengthUnit. */
    lengthUnit?: string;
    /** @deprecated Use export.fileName. */
    fileName?: string;
    /** @deprecated Use export.overwrite. */
    overwrite?: boolean;
    /** @deprecated Use export.coordinateOrigin. */
    coordinateOrigin?: { x: number; y: number };
    /** @deprecated Use export.lengthScale. */
    lengthScale?: number;
    /** @deprecated Use export.includeUnits. */
    includeUnits?: boolean;
}

export type WallFusionWorkflowResult = WallFusionCalculation & Partial<ExportWallSectionsCsvResult> & { report: ExportWallSectionsCsvResult | undefined };
/** @deprecated Legacy explicit CSV options preserve their non-optional report fields. */
export type LegacyWallFusionWorkflowOptions = WallFusionWorkflowOptions & { outputDirectory: string; analysisId: string; lengthUnit: string };

/** Coordinates independent calculation, optional CSV publication and optional CAD drawing. */
export class WallFusionWorkflow {
    static calculate(query: GeometryQuery, options: WallFusionCalculationOptions) {
        return WallFusionCalculator.calculate(query, options);
    }

    static run(query: GeometryQuery, drawing: Pick<CadDrawing, 'createLayer' | 'polyline'>, options: LegacyWallFusionWorkflowOptions): Promise<WallFusionWorkflowResult & ExportWallSectionsCsvResult>;
    static run(query: GeometryQuery, drawing: Pick<CadDrawing, 'createLayer' | 'polyline'>, options: WallFusionWorkflowOptions): Promise<WallFusionWorkflowResult>;
    static async run(query: GeometryQuery, drawing: Pick<CadDrawing, 'createLayer' | 'polyline'>, options: WallFusionWorkflowOptions): Promise<WallFusionWorkflowResult> {
        const reportOptions = options.export ?? (options.outputDirectory !== undefined ? {
            outputDirectory: options.outputDirectory, analysisId: options.analysisId ?? '', lengthUnit: options.lengthUnit ?? '',
            ...(options.fileName !== undefined ? { fileName: options.fileName } : {}),
            ...(options.overwrite !== undefined ? { overwrite: options.overwrite } : {}),
            ...(options.coordinateOrigin !== undefined ? { coordinateOrigin: options.coordinateOrigin } : {}),
            ...(options.lengthScale !== undefined ? { lengthScale: options.lengthScale } : {}),
            ...(options.includeUnits !== undefined ? { includeUnits: options.includeUnits } : {}),
        } : undefined);
        if (reportOptions && (!reportOptions.outputDirectory.trim() || !reportOptions.analysisId.trim() || !reportOptions.lengthUnit.trim()))
            throw new Error('Indica outputDirectory, analysisId y lengthUnit para exportar.');
        const calculation = await this.calculate(query, options);
        let report: ExportWallSectionsCsvResult | undefined;
        if (reportOptions) {
            // Reporting is loaded only when explicitly requested.
            const { exportWallSectionsCsv } = await import('../export/WallSectionCsvExporter.js');
            report = await exportWallSectionsCsv(calculation.results, {
                ...reportOptions, transformationFactor: options.transformationFactor, tags: calculation.tags, generatedAt: new Date().toISOString(),
            });
        }
        if (options.draw !== false) {
            const groups = [
                { results: calculation.main, options: options.drawOptions ?? {} },
                { results: calculation.reverse, options: { ...options.drawOptions, ...options.reverseDrawOptions } },
            ];
            for (const group of groups) {
                if (!group.results.length) continue;
                await WallFusionDrawer.draw(drawing, group.results, {
                    ...group.options, layer: group.options.layer ?? options.sources.output ?? 'SECCIONES_TRANSFORMADAS',
                });
            }
        }
        return { ...calculation, ...report, report };
    }
}
