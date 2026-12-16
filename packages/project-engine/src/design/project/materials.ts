import {resolveSlabReference} from '@app-alba/building-analysis/slab-reference';
import {maximumPanelThickness} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { units } from '@app-alba/engineering-units';
import { E070_TABLE_9, type MasonryUnitClassification } from '@app-alba/peru-rne';
import { assignedMaterial, elasticMaterial, findMaterial, type MaterialCatalog, type MaterialKind, type MasonryMaterialDefinition, type SteelMaterialDefinition } from '@app-alba/structural-core/materials/MaterialCatalog';
import type { DesignMaterials } from '@rolandoauqui99/masonry-design';
import type { BuildingProjectSettings, BuildingVerificationInput, ProjectBuilding, ProjectWallCoating } from '../../shared/contracts.js';
import { MASONRY_UI_SYSTEM } from '../../shared/masonry-contracts.js';
import { MODEL_UNITS, modelValueFrom, modelValueIn } from '../../shared/units.js';
import type { objectInputs } from './objectMaterials.js';

/** The kinds of material, as the engineer reads them. */
export const MATERIAL_KIND_LABELS: Readonly<Record<MaterialKind, string>> = { concrete: 'Concreto', steel: 'Acero', masonry: 'Albañilería', generic: 'Otro' };

/** Metering and E.070 input: the project building plus the assigned wall and concrete materials. */
export function verificationInput(building: ProjectBuilding, catalog: MaterialCatalog, objects: ReturnType<typeof objectInputs> = {}): BuildingVerificationInput {
  const masonry = assignedMaterial(catalog, 'walls');
  const concrete = assignedMaterial(catalog, 'concrete');
  const { wallCoatings, ...rest } = building;
  return resolveSlabReference({
    ...rest,
    ...(maximumPanelThickness(building.typicalFloor.slabAssignments??[])===undefined?{}:{slabReferencePolicy:'maximum-panel-thickness' as const}),
    ...(wallCoatings ? { wallCoatings: wallCoatings.map((coating) => coatingItem(coating, catalog)) } : {}),
    // The bond beam confines every wall; its weight is always metered.
    includeBondBeams: true,
    masonryUnit: masonry.unit,
    // Legacy plaster is replaced by wall coatings; its weight is not read while it is off.
    specificWeights: { masonry: masonry.specificWeight, concrete: concrete.specificWeight, plaster: 0 },
    masonryStrengthMpa: modelValueIn(masonry.compressiveStrength, 'stress', 'MPa'),
    masonryShearStrengthMpa: modelValueIn(masonry.shearStrength, 'stress', 'MPa'),
    // Placas and frame members with their own material or section (objectInputs); nothing for a plain masonry plan.
    ...objects,
  });
}

/** A coating takes its specific weight from its catalog material and applies to every level. */
function coatingItem(coating: ProjectWallCoating, catalog: MaterialCatalog): NonNullable<BuildingVerificationInput['wallCoatings']>[number] {
  const material = findMaterial(catalog, coating.materialId);
  if (!material) throw new Error(`Revestimiento ${coating.name}: material no definido.`);
  return {
    name: coating.name,
    ...(coating.enabled === undefined ? {} : { enabled: coating.enabled }),
    thickness: coating.thickness,
    specificWeight: material.specificWeight,
    faces: coating.faces,
    ...(coating.faceExclusions?{faceExclusions:coating.faceExclusions}:{}),
    ...(coating.faceSelections?{faceSelections:coating.faceSelections}:{}),
    ...(coating.direction ? { targets: { categories: [coating.direction] } } : {}),
    ...(coating.includeSills === undefined ? {} : { includeSills: coating.includeSills }),
  };
}

/** Coatings that reference a material, for delete protection in the catalog. */
export function coatingsUsing(building: ProjectBuilding, materialId: string): string[] {
  return (building.wallCoatings ?? []).filter((coating) => coating.materialId === materialId).map((coating) => `Revestimiento ${coating.name}`);
}

/** Elastic properties of the structural model, from the same catalog entries. */
export function modelMaterials(catalog: MaterialCatalog): Pick<BuildingProjectSettings, 'wallMaterial' | 'lintelMaterial'> {
  return { wallMaterial: elasticMaterial(assignedMaterial(catalog, 'walls')), lintelMaterial: elasticMaterial(assignedMaterial(catalog, 'concrete')) };
}

/** Confinement design materials, expressed in the unit context declared to the design engine. */
export function designMaterials(catalog: MaterialCatalog, normalWeight: boolean, reinforcement?: SteelMaterialDefinition): DesignMaterials {
  const stress = (value: number) => MODEL_UNITS.convertTo(value, 'stress', MASONRY_UI_SYSTEM);
  const concrete = assignedMaterial(catalog, 'concrete');
  const steel = reinforcement ?? assignedMaterial(catalog, 'reinforcement');
  return {
    concrete: { fc: stress(concrete.compressiveStrength), normalWeight },
    // One steel for longitudinal bars and hoops: that of the bar catalog, or the one assigned.
    steel: { fy: stress(steel.yieldStrength), fyt: stress(steel.yieldStrength), es: stress(steel.elasticModulus) },
  };
}

type MasonryStrengths = Pick<MasonryMaterialDefinition, 'unitStrength' | 'compressiveStrength' | 'shearStrength'>;

/** f'b, f'm and v'm of E.070 Table 9 for a unit, in model units. */
export function table9Strengths(unit: MasonryUnitClassification): MasonryStrengths {
  const properties = E070_TABLE_9[unit.table9Unit];
  return {
    unitStrength: modelValueFrom(properties.unitCompressiveStrengthMpa, 'stress', 'MPa'),
    compressiveStrength: modelValueFrom(properties.masonryCompressiveStrengthMpa, 'stress', 'MPa'),
    shearStrength: modelValueFrom(properties.masonryShearStrengthMpa, 'stress', 'MPa'),
  };
}

/** A masonry material in table mode always carries the Table 9 values of its unit. */
export function withTableStrengths(material: MasonryMaterialDefinition): MasonryMaterialDefinition {
  if(material.strengthSource !== 'table')return material;
  // Returning from custom values restores the raw material belonging to the selected table unit.
  return {...material,unit:{...material.unit,material:E070_TABLE_9[material.unit.table9Unit].rawMaterial},...table9Strengths(material.unit)};
}

/**
 * Catalogs saved before the strength source existed: values equal to Table 9 keep following the
 * table; any other value is the engineer's and stays custom.
 */
export function normalizeMasonryStrengths(catalog: MaterialCatalog): MaterialCatalog {
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  return {
    ...catalog,
    materials: catalog.materials.map((material) => {
      if (material.kind !== 'masonry' || (material as Partial<MasonryMaterialDefinition>).strengthSource) return material;
      const table = table9Strengths(material.unit);
      const tabulated = same(material.compressiveStrength, table.compressiveStrength) && same(material.shearStrength, table.shearStrength);
      return { ...material, strengthSource: tabulated ? 'table' : 'custom', unitStrength: table.unitStrength };
    }),
  };
}

/** Unit proposed for the first masonry material of a project; editable like any other field. */
export const DEFAULT_MASONRY_UNIT: MasonryUnitClassification = { unitClass: 'Ladrillo IV', table9Unit: 'clay-king-kong-industrial', material: 'clay', geometry: 'solid', production: 'industrial', grout: 'none' };

/** Density of reinforcing steel; the design window never stored a weight for it. */
const STEEL_DENSITY_KG_M3 = 7850;

/** Settings stored before the material catalog: properties spread over several forms. */
export interface LegacyMaterialSettings {
  building: Partial<Pick<BuildingVerificationInput, 'masonryUnit' | 'specificWeights' | 'masonryStrengthMpa'>>;
  wallMaterial?: { elasticModulus: number; shearModulus: number };
  lintelMaterial?: { elasticModulus: number; shearModulus: number };
}

/**
 * Builds the catalog from the values a project already used, so its results do not change.
 * ν is chosen so that E/(2(1+ν)) reproduces the stored shear modulus exactly; values that were
 * never stored are taken from the design window, where they lived until now.
 */
export function migrateLegacyMaterials(legacy: LegacyMaterialSettings, design: DesignMaterials): MaterialCatalog {
  const unit = legacy.building.masonryUnit;
  const wall = legacy.wallMaterial;
  const lintel = legacy.lintelMaterial;
  const weights = legacy.building.specificWeights;
  if (!unit || !wall || !lintel || !weights) throw new Error('El proyecto no contiene los materiales anteriores completos.');
  const poisson = (material: { elasticModulus: number; shearModulus: number }) => material.elasticModulus / (2 * material.shearModulus) - 1;
  const table = table9Strengths(unit);
  const fromDesign = (value: number) => MASONRY_UI_SYSTEM.convertTo(value, 'stress', MODEL_UNITS);
  return {
    materials: [
      {
        id: 'ALB', name: E070_TABLE_9[unit.table9Unit].denomination, kind: 'masonry', unit,
        elasticModulus: wall.elasticModulus, poissonRatio: poisson(wall), specificWeight: weights.masonry,
        ...table,
        // An adopted f'm (tests) made the strengths project values rather than Table 9 ones.
        strengthSource: legacy.building.masonryStrengthMpa === undefined ? 'table' : 'custom',
        ...(legacy.building.masonryStrengthMpa === undefined ? {} : { compressiveStrength: modelValueFrom(legacy.building.masonryStrengthMpa, 'stress', 'MPa') }),
      },
      {
        id: 'CONC', name: 'Concreto', kind: 'concrete',
        elasticModulus: lintel.elasticModulus, poissonRatio: poisson(lintel), specificWeight: weights.concrete,
        compressiveStrength: fromDesign(design.concrete.fc),
      },
      {
        id: 'ACERO', name: 'Acero de refuerzo', kind: 'steel',
        elasticModulus: fromDesign(design.steel.es), poissonRatio: 0.3, specificWeight: modelValueFrom(STEEL_DENSITY_KG_M3 * units.convert(1, 'g', 'm/s2'), 'volumetricWeight', 'N/m3'),
        yieldStrength: fromDesign(design.steel.fy),
      },
    ],
    assignments: { walls: 'ALB', concrete: 'CONC', reinforcement: 'ACERO' },
  };
}
