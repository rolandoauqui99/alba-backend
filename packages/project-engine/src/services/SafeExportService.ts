import type { SafeExportResult, SafeFoundationModel } from '../shared/safe.js';
import { CsiHostService, SAFE_PRODUCT } from './CsiHostService.js';
import type { RuntimePaths } from './RuntimePaths.js';
import { safeOperations } from './safePlan.js';
import { runSafeOperations } from './safeRunner.js';

/**
 * The foundation into a SAFE of its own: each export starts a new SAFE and builds the model in it, then lets the
 * bridge go and leaves SAFE open, the model unsaved, for the engineer to run, check and save. A SAFE already open is
 * never reached.
 */
export class SafeExportService {
  /** @param installation The executable of the SAFE chosen for this computer, where one is. */
  public constructor(private readonly paths: RuntimePaths, private readonly installation: () => Promise<string | undefined> = async () => undefined) {}

  public async export(model: SafeFoundationModel, progress: (message: string) => void): Promise<SafeExportResult> {
    const operations = safeOperations(model), host = new CsiHostService(this.paths, SAFE_PRODUCT, this.installation);
    progress('Iniciando SAFE…');
    try {
      const client = await host.connect();
      await runSafeOperations(client.SapModel, operations, (done, total) => progress(`SAFE: ${done} de ${total} operaciones`));
      return { version: client.capabilities.productVersion, areas: model.footing.areas.length, frames: model.frames.length, combinations: model.combinations.length };
    } finally {
      host.close();
    }
  }
}
