import { Layer } from 'cad-ts';
import type { LayerReference } from 'cad-ts';
import { CadDrawing } from '../cad/CadDrawing.js';
import type { Ring } from './PolygonOps.js';
import type { AutoCadColor } from '../cad/AutoCadColorAdapter.js';

export interface DrawPolygonOptions {
    layer: LayerReference;
    color?: AutoCadColor;
    /** @deprecated Prefer color. Numeric values retain their ACI meaning. */
    layerColorIndex?: AutoCadColor;
    offsetX?: number;
    offsetY?: number;
}

/** Shared AutoCAD adapter for drawing calculated polygon rings. */
export class PolygonDrawer {
    static async draw(
        cad: Pick<CadDrawing, 'createLayer' | 'polyline'>,
        rings: Ring[],
        options: DrawPolygonOptions,
    ): Promise<void> {
        await cad.createLayer(options.layer, Layer.color(options.layer, options.color ?? options.layerColorIndex ?? 7));
        const offsetX = options.offsetX ?? 0;
        const offsetY = options.offsetY ?? 0;

        for (const ring of rings) {
            if (ring.length < 2) continue;
            await cad.polyline(
                ring.map((point) => ({
                    x: point.x + offsetX,
                    y: point.y + offsetY,
                    z: 0,
                })),
                true,
                { layer: options.layer },
            );
        }
    }
}
