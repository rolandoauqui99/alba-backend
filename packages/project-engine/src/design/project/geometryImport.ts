import type { GeometryImportActionResult, ProjectGeometry } from '../../shared/contracts.js';
import { projectEditor } from './editor/ProjectEditor.js';
import { projectLayers } from './planCatalog.js';
import type { ProjectDocument } from './ProjectDocument.js';
import type { SettingsDraft } from './SettingsDraft.js';
import type { LogEntry, WorkspaceStore } from './workspaceStore.js';

export type SettingsTransaction = ReturnType<SettingsDraft['transaction']>;

export interface DrawingImportPort {
  store: WorkspaceStore;
  read(request: { layers: readonly string[] }): Promise<GeometryImportActionResult>;
  log(level: LogEntry['level'], message: string): void;
  apply(geometry: ProjectGeometry): void;
}

/** Whether a new drawing would take something away from the project. */
export function importReplacesModel(document: ProjectDocument): boolean {
  return projectEditor.entities(document).some((entity) => !entity.reference);
}

/**
 * Reads the drawing with the layers chosen and only then adopts them: until it has been read the project stays as it was,
 * since those layers decide what each imported object is, and with it which of them count as deleted.
 */
export async function importDrawing({ store, read, log, apply }: DrawingImportPort, transaction: SettingsTransaction): Promise<void> {
  store.dispatch({ type: 'importing', active: true });
  try {
    log('info', 'Leyendo capas de AutoCAD.');
    const response = await read({ layers: projectLayers(transaction.next.building) });
    if (!response.ok) { log('error', response.message); return; }
    store.dispatch({ type: 'busy', busy: false });
    store.dispatch({ type: 'settings-batch', ...transaction });
    apply(response.data);
  } catch (error) {
    log('error', error instanceof Error ? error.message : String(error));
  } finally {
    store.dispatch({ type: 'importing', active: false });
  }
}
