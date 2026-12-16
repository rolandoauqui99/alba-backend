import type { ElementMaterial } from '../planDefinitions.js';
import type { StageSpec } from '../stageSpec.js';
import type { JobId } from '../ProjectDocument.js';

export type StructuralModuleId = 'masonry' | 'concrete' | 'steel' | 'soil';

/** What a module can do, and whether it does: an unavailable capability is said so, never simulated. */
export interface ModuleCapability {
  id: string;
  label: string;
  status: 'available' | 'unavailable';
  /** Where it is done, or what it lacks. */
  detail?: string;
}

/**
 * A design speciality: the norm it applies, the materials whose elements it designs, what it can do, and the stages
 * it adds to the flow. It depends on the common core, never on another module; the application composes them.
 */
export interface StructuralModule {
  id: StructuralModuleId;
  name: string;
  norm: { code: string; edition?: string };
  materials: readonly ElementMaterial[];
  capabilities: readonly ModuleCapability[];
  /** Its design stages, numbered within the one flow of the application. */
  stages: readonly StageSpec[];
  /** Of its jobs, those a common job must find current where the module is in the project: what it reports besides its own. */
  evidence?: Partial<Record<JobId, readonly JobId[]>>;
}
