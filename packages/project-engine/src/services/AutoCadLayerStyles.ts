import { RgbColor, type AutoCad } from '@app-alba/autocad-client';
import type { LayerStyleSource } from './LayerStyleSource.js';
import type { ImportedLayerStyles } from '../shared/contracts.js';
/** Reads resolved RGB from the host rather than guessing an ACI palette in the renderer. */
export class AutoCadLayerStyles implements LayerStyleSource {
    constructor(private readonly layers: Pick<AutoCad['layers'], 'getAll' | 'get'>) { }
    async read(names: readonly string[]): Promise<ImportedLayerStyles> {
        const catalog = await this.layers.getAll(), byName = new Map(catalog.map(layer => [layer.name.toLowerCase(), layer]));
        const result: Record<string, {
            color: string;
        }> = {};
        for (const name of [...new Set(names)]) {
            const metadata = byName.get(name.toLowerCase());
            if (!metadata)
                throw new Error('La capa ' + name + ' ya no existe en AutoCAD.');
            if (metadata.color !== undefined && typeof metadata.color !== 'number') {
                result[name] = { color: RgbColor.from(metadata.color).toHex() };
                continue;
            }
            const layer = await this.layers.get(metadata.name);
            let rgb: Awaited<ReturnType<typeof this.layers.get>> | undefined;
            try {
                rgb = await layer.get<Awaited<ReturnType<typeof this.layers.get>>>('TrueColor');
                const values = await rgb.snapshot('Red', 'Green', 'Blue');
                result[name] = { color: new RgbColor(Number(values.Red), Number(values.Green), Number(values.Blue)).toHex() };
            }
            finally {
                await Promise.allSettled([layer.release(), ...(rgb ? [rgb.release()] : [])]);
            }
        }
        return result;
    }
}
