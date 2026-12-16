import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';
import type { CadDrawing } from '../../cad/CadDrawing.js';

import { TributaryAreaDrawer, type DrawTributaryOptions } from './TributaryAreaDrawer.js';
import { TributaryAreaService } from './TributaryAreaService.js';
import type { TributaryAnalysisOptions, TributaryAnalysisResult } from './types.js';

/** Convenience facade; calculation and drawing remain independently usable. */
export class TributaryAreaWorkflow {
    static async run(
        query: CadGeometry,
        drawing: CadDrawing,
        analysis: TributaryAnalysisOptions,
        draw: DrawTributaryOptions,
    ): Promise<TributaryAnalysisResult> {
        const result = await TributaryAreaService.analyze(query, analysis);
        await TributaryAreaDrawer.draw(drawing, result, draw, query);
        return result;
    }
}
