import type { ImportedLayerStyles } from '../shared/contracts.js';
/** Optional appearance capability at a geometry import boundary. */
export interface LayerStyleSource {
    read(names: readonly string[]): Promise<ImportedLayerStyles>;
}
