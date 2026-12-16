import { assignedMaterial, elasticMaterial, findMaterial, materialElasticModulus, objectMaterials, type ObjectMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { stairInputs } from './stairs.js';
import type { BuildingVerificationInput } from '../../shared/contracts.js';
import { effectiveGeometry } from './geometry.js';
import { FRAME_CATEGORIES, roleLayers, type ElementMaterial } from './planDefinitions.js';
import { openingInputs } from './openings.js';
import { objectLevelInputs } from './objectLevels.js';
import type { ProjectSettings } from './ProjectDocument.js';

/**
 * Objects with a material of their own (MaterialCatalog.elements), as the calculations read it. A role suggests a
 * material; the catalog holds the one the engineer gave an object instead.
 */
export function ownMaterialKind(settings: Pick<ProjectSettings, 'materials'>, handle: string): ElementMaterial | undefined {
  const id = settings.materials.elements?.[handle];
  const kind = id === undefined ? undefined : findMaterial(settings.materials, id)?.kind;
  return kind === 'masonry' || kind === 'concrete' || kind === 'steel' ? kind : undefined;
}

/** The category of every object of the plan, by handle (wall, frame-column, beam…). */
export function objectCategories(settings: ProjectSettings): ReadonlyMap<string, string> {
  if (!settings.geometry) return new Map();
  const layers = effectiveGeometry(settings).layers;
  return new Map(roleLayers(settings.building).flatMap(({ category, layers: names }) => names.flatMap((name) => (layers[name] ?? []).map((object) => [object.handle, category] as const))));
}

/** Drawn walls that are concrete placas: no E.070 masonry check or design is made on them. */
export function placaHandles(settings: ProjectSettings): ReadonlySet<string> {
  const categories = objectCategories(settings);
  return new Set(Object.keys(settings.materials.elements ?? {}).filter((handle) => categories.get(handle) === 'wall' && ownMaterialKind(settings, handle) === 'concrete'));
}

/**
 * What the backend reads of the objects of their own: the walls of another material (placas) with the masonry's Em
 * their Ec/Em needs (E.070 7.1.2b), and the frame members with their own section or material. Nothing of it when
 * there are none, so a project without them sends what it always sent.
 */
export function objectInputs(settings: ProjectSettings): Pick<BuildingVerificationInput, 'objectMaterials' | 'masonryElasticModulus' | 'frames' | 'openings' | 'objectLevels' | 'stairs'> {
  const own = settings.materials.elements ?? {}, sections = settings.frameSections ?? {}, holes = { ...openingInputs(settings), ...objectLevelInputs(settings), ...stairInputs(settings) };
  if (!Object.keys(own).length && !Object.keys(sections).length) return holes;
  const categories = objectCategories(settings);
  const walls = Object.fromEntries(Object.entries(objectMaterials(settings.materials)).filter(([handle]) => categories.get(handle) === 'wall')) as Record<string, ObjectMaterial>;
  const frames = Object.fromEntries([...new Set([...Object.keys(own), ...Object.keys(sections)])].filter((handle) => FRAME_CATEGORIES.includes(categories.get(handle) ?? '')).map((handle) => {
    const material = own[handle] === undefined ? undefined : findMaterial(settings.materials, own[handle]!);
    return [handle, { ...(sections[handle] ? { section: sections[handle]! } : {}), ...(material ? { material: { elastic: elasticMaterial(material), specificWeight: material.specificWeight } } : {}) }];
  }));
  return {
    ...(Object.keys(walls).length ? { objectMaterials: walls, masonryElasticModulus: materialElasticModulus(assignedMaterial(settings.materials, 'walls')) } : {}),
    ...(Object.keys(frames).length ? { frames } : {}),
    ...holes,
  };
}

/** Frame members whose section cannot be computed yet: a beam without depth, a general section with a property missing. */
export function frameSectionProblems(settings: ProjectSettings): { handle: string; label: string }[] {
  const categories = objectCategories(settings), sections = settings.frameSections ?? {};
  return [...categories].flatMap(([handle, category]) => {
    if (!FRAME_CATEGORIES.includes(category)) return [];
    const section = sections[handle];
    if (section?.kind === 'general') return (['area', 'i33', 'i22', 'torsion', 'as2', 'as3'] as const).every((key) => section[key] > 0) ? [] : [{ handle, label: 'Sección general incompleta' }];
    return category === 'beam' && !(section?.kind === 'rectangular' && section.depth! > 0) ? [{ handle, label: 'Viga sin peralte' }] : [];
  });
}

/** Whether the plan has frame members: their stiffness needs the centre of rigidity of unit loads. */
export const hasFrames = (settings: ProjectSettings): boolean => [...objectCategories(settings).values()].some((category) => FRAME_CATEGORIES.includes(category));
