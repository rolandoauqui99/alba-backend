import { CORE_STAGES } from '../coreStages.js';
import { roleLayers, roleMaterial, type ElementMaterial } from '../planDefinitions.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import type { StageId, StageSpec } from '../stageSpec.js';
import type { JobId } from '../ProjectDocument.js';
import { declaredMaterials } from '../structuralSystem.js';
import { ownMaterialKind } from '../objectMaterials.js';
import { CONCRETE_MODULE } from './concrete.js';
import type { StructuralModule } from './contracts.js';
import { MASONRY_MODULE } from './masonry.js';
import { SOIL_MODULE } from './soil.js';
import { STEEL_MODULE } from './steel.js';

/** Every design module the application has; adding one is adding it here. */
export const MODULES: readonly StructuralModule[] = [MASONRY_MODULE, CONCRETE_MODULE, STEEL_MODULE, SOIL_MODULE];

const byNumber = (a: StageSpec, b: StageSpec) => a.number - b.number;
/** The one flow: the common stages and those of every module, in their numbers' order. */
export const ALL_STAGES: readonly StageSpec[] = [...CORE_STAGES, ...MODULES.flatMap((module) => module.stages)].sort(byNumber);

/** The module a stage belongs to; undefined for the common ones. */
export const stageModule = (id: StageId): StructuralModule | undefined => MODULES.find((module) => module.stages.some((stage) => stage.id === id));

/**
 * The materials of a project: those its declared systems bring and those of the elements it holds. A masonry
 * project with lintels and confinement columns is masonry and concrete.
 */
export function projectMaterials(settings: ProjectSettings): ReadonlySet<ElementMaterial> {
  const materials = new Set<ElementMaterial>();
  for (const material of declaredMaterials(settings)) if (material === 'masonry' || material === 'concrete' || material === 'steel') materials.add(material);
  // Each drawn object is of its role's material unless it has one of its own (a concrete placa drawn as a wall).
  const layers = settings.geometry?.layers ?? {};
  for (const { role, layers: names } of roleLayers(settings.building))
    for (const object of names.flatMap((name) => layers[name] ?? []))
      materials.add(ownMaterialKind(settings, object.handle) ?? roleMaterial(role as Parameters<typeof roleMaterial>[0]));
  return materials;
}

/** The modules that design something of the project. */
export const applicableModules = (settings: ProjectSettings): StructuralModule[] => {
  const materials = projectMaterials(settings);
  return MODULES.filter((module) => module.materials.some((material) => materials.has(material)));
};

/** The jobs of the modules that a common job must find current, of every module or of those given. */
export const moduleEvidence = (id: JobId, modules: readonly StructuralModule[] = MODULES): JobId[] => modules.flatMap((module) => module.evidence?.[id] ?? []);

/** The jobs the automatic flow runs, in the order of their stages: every stage's but those run from their own window. */
export const FLOW_ORDER: readonly JobId[] = [...new Set(ALL_STAGES.filter((stage) => stage.job && !stage.unavailable && !stage.manual).map((stage) => stage.job!))];

/** The stages of a project's flow: the common ones and those of its modules. */
export const projectStages = (settings: ProjectSettings): StageSpec[] => {
  const modules = applicableModules(settings);
  return ALL_STAGES.filter((stage) => { const owner = stageModule(stage.id); return !owner || modules.includes(owner); });
};
