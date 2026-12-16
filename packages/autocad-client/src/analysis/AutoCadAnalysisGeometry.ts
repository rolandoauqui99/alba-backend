import { CadGeometry, CadTags, type CadNativeClient, type LayerReference, type RawGeometry } from 'cad-ts';
import type { GeometryQuery } from '@app-alba/analysis-core';

/** Explicit adapter to the bridge's reduced polygon projection used by existing analysis algorithms.
 * General CAD reads use session.entities and keep their exact native entity representation.
 */
export class AutoCadAnalysisGeometry implements GeometryQuery {
  private readonly polygons: CadGeometry;
  private readonly tags: CadTags;
  constructor(client: CadNativeClient) {
    this.polygons = new CadGeometry(client);
    this.tags = new CadTags(client);
  }
  getGeometryByLayer(layer: LayerReference): Promise<RawGeometry[]> { return this.polygons.getGeometryByLayer(layer); }
  getGeometryByTag(tag: string): Promise<RawGeometry[]> { return this.polygons.getGeometryByTag(tag); }
  getTagsByHandles(handles: string[]): Promise<Record<string, string | null>> { return this.tags.getMany(handles); }
}
