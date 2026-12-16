import {masonryElasticModuli} from '@app-alba/peru-rne/numeric/MasonryElasticity';
import type { MasonryUnitClassification } from '@app-alba/peru-rne';
import type { ElasticMaterial } from '../domain/types.js';

/**
 * Project material catalog: each material is defined once and referenced by a stable id.
 * Values are in the consistent model units (kN, m): moduli and strengths in F/L², γ in F/L³.
 */
export type MaterialKind = 'concrete' | 'steel' | 'masonry' | 'generic';

export interface MaterialBase {
  id: string;
  name: string;
  kind: MaterialKind;
  /** E, F/L². */
  elasticModulus: number;
  /** ν, dimensionless; the shear modulus follows the isotropic relation G = E / (2(1 + ν)). */
  poissonRatio: number;
  /** γ, specific weight F/L³ (not mass density). */
  specificWeight: number;
}

export interface ConcreteMaterialDefinition extends MaterialBase {
  kind: 'concrete';
  /** f'c, F/L². */
  compressiveStrength: number;
}

export interface SteelMaterialDefinition extends MaterialBase {
  kind: 'steel';
  /** fy, F/L². */
  yieldStrength: number;
}

/** Where f'b, f'm and v'm come from: E.070 Table 9 for the unit, or the engineer's values (tests). */
export type MasonryStrengthSource = 'table' | 'custom';

export interface MasonryMaterialDefinition extends MaterialBase {
  kind: 'masonry';
  strengthSource: MasonryStrengthSource;
  /** Omitted/custom preserves previously adopted or experimental E; e070 derives E from f'm. */
  elasticModulusSource?: 'e070' | 'custom';
  /** f'b of the unit, F/L². */
  unitStrength: number;
  /** f'm, F/L². */
  compressiveStrength: number;
  /** v'm, F/L². */
  shearStrength: number;
  /** E.070 unit used by the normative checks (Tables 1 and 9). */
  unit: MasonryUnitClassification;
}

/** Any other material: general properties only; specific contracts extend MaterialBase. */
export interface GenericMaterialDefinition extends MaterialBase {
  kind: 'generic';
}

export type MaterialDefinition = ConcreteMaterialDefinition | SteelMaterialDefinition | MasonryMaterialDefinition | GenericMaterialDefinition;
export type MaterialOfKind<K extends MaterialKind> = Extract<MaterialDefinition, { kind: K }>;

/**
 * Element groups that receive a material, with the kinds they accept. The structural model
 * uses one concrete for confinement columns, bond beams, lintels and slabs.
 */
export const MATERIAL_ELEMENTS = {
  walls: { label: 'Muros', kinds: ['masonry'] },
  concrete: { label: 'Columnas, soleras, dinteles y losas', kinds: ['concrete'] },
  reinforcement: { label: 'Acero de refuerzo', kinds: ['steel'] },
} as const satisfies Readonly<Record<string, { label: string; kinds: readonly MaterialKind[] }>>;

export type MaterialElement = keyof typeof MATERIAL_ELEMENTS;
export type MaterialAssignments = Readonly<Record<MaterialElement, string>>;

export interface MaterialCatalog {
  materials: readonly MaterialDefinition[];
  /** The material each element group takes unless an object has its own. */
  assignments: MaterialAssignments;
  /**
   * Objects with a material of their own, by drawing handle (a concrete placa drawn with the wall tool). The role
   * suggests a material; this records the one the engineer chose instead.
   */
  elements?: Readonly<Record<string, string>>;
}

/**
 * Kinds an object of a group may take instead of the group's: a wall may be a concrete placa (E.070 2.1.19). A wall
 * of another masonry is not offered: the E.070 checks read one masonry (f'm, v'm) for the whole building.
 */
export const OBJECT_MATERIAL_KINDS: Readonly<Partial<Record<MaterialElement, readonly MaterialKind[]>>> = {
  walls: ['concrete'],
  // A frame member (column, beam, brace of a frame) is of any concrete or a structural steel of the catalog.
  concrete: ['concrete', 'steel'],
};

/** What the calculations read of an object's own material. */
export interface ObjectMaterial {
  id: string;
  kind: MaterialKind;
  /** γ, F/L³. */
  specificWeight: number;
  elastic: ElasticMaterial;
}

/** The objects with a material of their own, resolved; empty when every object takes its role's. */
export function objectMaterials(catalog: MaterialCatalog): Record<string, ObjectMaterial> {
  return Object.fromEntries(Object.entries(catalog.elements ?? {}).map(([handle, id]) => {
    const material = findMaterial(catalog, id);
    if (!material) throw new Error(`Objeto ${handle}: el material ${id} no existe.`);
    return [handle, { id, kind: material.kind, specificWeight: material.specificWeight, elastic: elasticMaterial(material) }];
  }));
}

/** Materials an element group may receive. */
export function compatibleMaterials(catalog: MaterialCatalog, element: MaterialElement): MaterialDefinition[] {
  const kinds: readonly MaterialKind[] = MATERIAL_ELEMENTS[element].kinds;
  return catalog.materials.filter((material) => kinds.includes(material.kind));
}

/** Element groups that reference a material; a referenced material cannot be deleted. */
export function materialUsage(catalog: MaterialCatalog, id: string): MaterialElement[] {
  return (Object.keys(catalog.assignments) as MaterialElement[]).filter((element) => catalog.assignments[element] === id);
}

export function findMaterial(catalog: MaterialCatalog, id: string): MaterialDefinition | undefined {
  return catalog.materials.find((material) => material.id === id);
}

/** The material assigned to an element group, typed by the kind the group accepts. */
export function assignedMaterial<E extends MaterialElement>(catalog: MaterialCatalog, element: E): MaterialOfKind<(typeof MATERIAL_ELEMENTS)[E]['kinds'][number]> {
  const material = findMaterial(catalog, catalog.assignments[element]);
  if (!material) throw new Error(`${MATERIAL_ELEMENTS[element].label}: material no asignado.`);
  if (!(MATERIAL_ELEMENTS[element].kinds as readonly MaterialKind[]).includes(material.kind)) {
    throw new Error(`${MATERIAL_ELEMENTS[element].label}: ${material.name} no es compatible.`);
  }
  return material as MaterialOfKind<(typeof MATERIAL_ELEMENTS)[E]['kinds'][number]>;
}

/** One source of E for validation, adapters and UI; legacy/experimental values remain explicit. */
export function materialElasticModulus(material:MaterialDefinition):number {
 return material.kind==='masonry' && material.elasticModulusSource==='e070'
  ? masonryElasticModuli(material.unit.material,material.compressiveStrength).elasticModulus : material.elasticModulus;
}
/** Adopt E.070 elasticity on an explicitly confirmed masonry edit, without converting units. */
export function withE070MasonryElasticity(material:MasonryMaterialDefinition):MasonryMaterialDefinition {
 return {...material,elasticModulusSource:'e070',elasticModulus:masonryElasticModuli(material.unit.material,material.compressiveStrength).elasticModulus};
}
/** Elastic properties consumed by the structural model and the analysis engines. */
export function elasticMaterial(material: MaterialDefinition): ElasticMaterial {
  const elasticModulus = materialElasticModulus(material);
  return {
    elasticModulus,
    shearModulus: elasticModulus / (2 * (1 + material.poissonRatio)),
    poissonRatio: material.poissonRatio,
    weightPerVolume: material.specificWeight,
    ...(material.kind === 'concrete' || material.kind === 'masonry' ? { compressiveStrength: material.compressiveStrength } : {}),
  };
}

/** Missing or inconsistent data, stated instead of being replaced by defaults. */
export function validateMaterialCatalog(catalog: MaterialCatalog): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const material of catalog.materials) {
    const label = material.name.trim() || material.id;
    if (!material.id.trim()) errors.push('Material sin ID.');
    else if (ids.has(material.id)) errors.push(`ID de material duplicado: ${material.id}.`);
    ids.add(material.id);
    if (!material.name.trim()) errors.push(`Material ${material.id}: falta el nombre.`);
    else if (names.has(material.name.trim().toLowerCase())) errors.push(`Nombre de material repetido: ${material.name}.`);
    names.add(material.name.trim().toLowerCase());
    for (const [name, value] of requiredProperties(material)) {
      if (!Number.isFinite(value) || value <= 0) errors.push(`${label}: falta ${name}.`);
    }
    if (!Number.isFinite(material.poissonRatio) || material.poissonRatio < 0 || material.poissonRatio >= 0.5) errors.push(`${label}: ν debe estar entre 0 y 0.5.`);
  }
  for (const element of Object.keys(MATERIAL_ELEMENTS) as MaterialElement[]) {
    try { assignedMaterial(catalog, element); } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  }
  for (const [handle, id] of Object.entries(catalog.elements ?? {})) if (!findMaterial(catalog, id)) errors.push(`Objeto ${handle}: el material ${id} no existe.`);
  return errors;
}

function requiredProperties(material: MaterialDefinition): [string, number][] {
  const general: [string, number][] = [['E', materialElasticModulus(material)], ['γ', material.specificWeight]];
  // Other materials (mortars, finishes) may serve only as weight; their stiffness is optional.
  switch (material.kind) {
    case 'concrete': return [...general, ["f'c", material.compressiveStrength]];
    case 'steel': return [...general, ['fy', material.yieldStrength]];
    case 'masonry': return [...general, ["f'b", material.unitStrength], ["f'm", material.compressiveStrength], ["v'm", material.shearStrength]];
    case 'generic': return [['γ', material.specificWeight]];
  }
}
