import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RuntimePaths } from './services/RuntimePaths.js';

/** The compiled worker scripts of this package, beside this file. */
const workers = fileURLToPath(new URL('./workers/', import.meta.url));

/**
 * Where the backend finds its workers when it runs from this package: the scripts of `dist/workers`, run by the Node
 * that runs the host. ETABS, Revit, AutoCAD and SAFE need their programs installed; without them, those methods fail.
 */
export function packageRuntimePaths({ userData, workingDirectory = process.cwd(), etabsHostCandidates = [], openSeesBinding }: {
  userData: string; workingDirectory?: string; etabsHostCandidates?: readonly string[]; openSeesBinding?: string;
}): RuntimePaths {
  return {
    userData, workingDirectory, etabsHostCandidates,
    openSeesWorker: join(workers, 'opensees-analysis-worker.js'),
    masonryWorker: join(workers, 'masonry-design-worker.js'),
    torsionWorker: join(workers, 'torsion-worker.js'),
    openSeesBinding,
    nodeExecutable: process.env.APP_ALBA_NODE_EXECUTABLE?.trim() || process.execPath,
  };
}
