import type { WallCoatingItem } from '@app-alba/analysis-core';
import type { MaterialCatalog } from '@app-alba/structural-core/materials/MaterialCatalog';
import type { BuildingVerificationInput, ProjectWallCoating } from '../../shared/contracts.js';
import { createMaterial, updateMaterial } from './materialEditing.js';

/** A coating as stored before it referenced the material catalog: γ inline. */
type InlineCoating = Pick<WallCoatingItem, 'name' | 'enabled' | 'thickness' | 'specificWeight' | 'faces' | 'targets' | 'includeSills'>;

/**
 * Projects saved before configurable coatings stored plaster as thickness + specific weight +
 * on/off flag. They become one equivalent two-face coating, so their results do not change.
 */
export function migrateLegacyPlaster<B extends Pick<BuildingVerificationInput, 'includePlaster' | 'typicalFloor' | 'specificWeights'> & { wallCoatings?: readonly unknown[] }>(building: B): B {
  if (building.wallCoatings) return building;
  const legacy = building.includePlaster !== false && building.typicalFloor.plasterThickness > 0;
  const coatings: InlineCoating[] = legacy
    ? [{ name: 'Tarrajeo', thickness: building.typicalFloor.plasterThickness, specificWeight: building.specificWeights.plaster, faces: 2, includeSills: true }]
    : [];
  return { ...building, includePlaster: false, typicalFloor: { ...building.typicalFloor, plasterThickness: 0 }, wallCoatings: coatings };
}

/**
 * Coatings with an inline γ reference a catalog material instead: an existing material with that
 * γ, or a new one ("Mortero") holding it. Coatings already referencing a material are kept.
 */
export function adoptCoatingMaterials(coatings: readonly (ProjectWallCoating | InlineCoating)[], catalog: MaterialCatalog): { coatings: ProjectWallCoating[]; catalog: MaterialCatalog } {
  let next = catalog;
  const adopted = coatings.map((coating): ProjectWallCoating => {
    if ('materialId' in coating) return coating;
    let material = next.materials.find((item) => item.kind === 'generic' && Math.abs(item.specificWeight - coating.specificWeight) <= 1e-9 * coating.specificWeight);
    if (!material) {
      next = createMaterial(next, 'generic');
      const created = next.materials.at(-1)!;
      material = { ...created, name: uniqueName(next, 'Mortero'), specificWeight: coating.specificWeight };
      next = updateMaterial(next, created.id, material);
    }
    const categories = coating.targets?.categories;
    return {
      name: coating.name,
      ...(coating.enabled === undefined ? {} : { enabled: coating.enabled }),
      materialId: material.id,
      thickness: coating.thickness,
      faces: coating.faces,
      ...(categories?.length === 1 ? { direction: categories[0]! } : {}),
      ...(coating.includeSills === undefined ? {} : { includeSills: coating.includeSills }),
    };
  });
  return { coatings: adopted, catalog: next };
}

function uniqueName(catalog: MaterialCatalog, base: string): string {
  const names = new Set(catalog.materials.map((material) => material.name.toLowerCase()));
  for (let index = 1; ; index += 1) {
    const name = index === 1 ? base : `${base} ${index}`;
    if (!names.has(name.toLowerCase())) return name;
  }
}
