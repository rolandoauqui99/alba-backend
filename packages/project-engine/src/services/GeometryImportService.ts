import { ProjectGeometrySnapshot } from '@app-alba/analysis-core/geometry/ProjectGeometrySnapshot';
import type { GeometryImportRequest, ProjectGeometry } from '../shared/contracts.js';
import type { GeometrySession } from './GeometrySession.js';

/** The only reader of the live drawing: captures the configured layers for the project. */
export class GeometryImportService {
  private readonly session: GeometrySession;

  public constructor(session: GeometrySession) {
    this.session = session;
  }

  public import(request: GeometryImportRequest): Promise<ProjectGeometry> {
    return this.session(async ({query,layerStyles})=>{
      const snapshot=await ProjectGeometrySnapshot.capture(query,request.layers);
      const styles=await layerStyles?.read(request.layers);
      return {...snapshot.toDocument(new Date().toISOString()),...(styles?{sourceLayerStyles:styles}:{})};
    });
  }
}
