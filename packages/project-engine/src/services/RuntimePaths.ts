import { join, resolve } from 'node:path';

/** Locations of bundled backends; the only place that knows packaged vs. development layout. */
export interface RuntimePaths {
  userData: string;
  workingDirectory: string;
  etabsHostCandidates: readonly string[];
  openSeesWorker: string;
  masonryWorker: string;
  torsionWorker: string;
  openSeesBinding: string | undefined;
  nodeExecutable: string;
}

/** Where the host runs from: the desktop application, or the server that serves the same backend. */
export interface RuntimeLayout {
  /** An installed application, its backends under the resources; otherwise the repository. */
  packaged: boolean;
  /** The application's own folder: apps/desktop in the repository. */
  appPath: string;
  /** The installed application's resources; unused unless packaged. */
  resourcesPath: string;
  userData: string;
  /** The folder of the worker scripts the build emits beside the code that runs them. */
  workersDirectory: string;
}

export function runtimePaths(layout: RuntimeLayout): RuntimePaths {
  const backends = (...parts: string[]) => resolve(layout.resourcesPath, 'backends', ...parts);
  const { packaged, appPath } = layout;
  return {
    userData: layout.userData,
    // Standalone Node cannot use app.asar (a file) as its working directory.
    workingDirectory: packaged ? layout.resourcesPath : appPath,
    etabsHostCandidates: packaged
      ? [backends('etabs', 'EtabsRealtimeBridge.Host.exe')]
      : [resolve(appPath, '..', '..', 'node_modules', 'csi-ts', 'host', 'win-x64', 'EtabsRealtimeBridge.Host.exe')],
    openSeesWorker: packaged ? backends('opensees', 'opensees-analysis-worker.cjs') : join(layout.workersDirectory, 'opensees-analysis-worker.cjs'),
    masonryWorker: join(layout.workersDirectory, 'masonry-design-worker.cjs'),
    torsionWorker: join(layout.workersDirectory, 'torsion-worker.cjs'),
    openSeesBinding: packaged ? backends('opensees', 'opensees.node') : undefined,
    // The Windows addon links against node.exe, so ship a dedicated runtime.
    nodeExecutable: process.env.APP_ALBA_NODE_EXECUTABLE?.trim()
      || (packaged ? backends('node', 'node.exe') : resolve(appPath, '.runtime', 'node.exe')),
  };
}
