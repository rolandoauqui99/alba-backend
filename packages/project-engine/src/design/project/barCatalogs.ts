import { assignedMaterial, findMaterial, type MaterialCatalog, type SteelMaterialDefinition } from '@app-alba/structural-core/materials/MaterialCatalog';
import { validateCatalog, type ReinforcementCatalog } from '@rolandoauqui99/masonry-design';
import { toDesign } from './designUnits.js';
import { modelValueFrom } from '../../shared/units.js';

/** A round bar: its name (#3, 3/8", 12 mm…) and its diameter, in model units. The area is π·d²/4. */
export interface BarSize { name: string; diameter: number }

/** The bars a design may use, all of one steel. */
export interface BarCatalog { id: string; name: string; steelId: string; bars: readonly BarSize[] }

export const DEFAULT_BAR_CATALOG_ID = 'BARRAS';

/** Commercial round bars, by nominal diameter in mm. */
const DEFAULT_BARS: readonly { name: string; mm: number }[] = [
  { name: 'Ø 6 mm', mm: 6 }, { name: 'Ø 1/4"', mm: 6.35 }, { name: 'Ø 8 mm', mm: 8 }, { name: 'Ø 3/8"', mm: 9.525 }, { name: 'Ø 1/2"', mm: 12.7 },
  { name: 'Ø 5/8"', mm: 15.875 }, { name: 'Ø 3/4"', mm: 19.05 },
];

/** The commercial bars, with the reinforcement steel assigned in the project. */
export function defaultBarCatalog(materials: MaterialCatalog): BarCatalog {
  return {
    id: DEFAULT_BAR_CATALOG_ID, name: 'Barras corrugadas', steelId: assignedMaterial(materials, 'reinforcement').id,
    bars: DEFAULT_BARS.map((bar) => ({ name: bar.name, diameter: modelValueFrom(bar.mm, 'length', 'mm') })),
  };
}

/** The catalogs of the project; one that never defined any has the default one. */
export const barCatalogs = (settings: { barCatalogs?: readonly BarCatalog[]; materials: MaterialCatalog }): readonly BarCatalog[] =>
  settings.barCatalogs ?? [defaultBarCatalog(settings.materials)];

/** The catalog chosen by id, or the first one when that one is gone. */
export function chosenBarCatalog(settings: Parameters<typeof barCatalogs>[0], id: string | undefined): BarCatalog {
  const catalogs = barCatalogs(settings), catalog = catalogs.find((item) => item.id === id) ?? catalogs[0];
  if (!catalog) throw new Error('Define un catálogo de barras.');
  return catalog;
}

/** The steel of a catalog, which must be a steel of the material catalog. */
export function catalogSteel(catalog: BarCatalog, materials: MaterialCatalog): SteelMaterialDefinition {
  const steel = findMaterial(materials, catalog.steelId);
  if (steel?.kind !== 'steel') throw new Error(`Catálogo ${catalog.name}: el acero no está definido.`);
  return steel;
}

/** What keeps a catalog from being used; empty when it can be. */
export function barCatalogIssues(catalog: BarCatalog, materials: MaterialCatalog): string[] {
  const issues: string[] = [];
  if (!catalog.name.trim()) issues.push('El catálogo no tiene nombre.');
  if (findMaterial(materials, catalog.steelId)?.kind !== 'steel') issues.push('Elige un acero del catálogo de materiales.');
  if (!catalog.bars.length) issues.push('Agrega al menos una barra.');
  const names = catalog.bars.map((bar) => bar.name.trim());
  if (names.some((name) => !name)) issues.push('Toda barra necesita un nombre.');
  if (new Set(names).size !== names.length) issues.push('Hay nombres de barra repetidos.');
  if (catalog.bars.some((bar) => !Number.isFinite(bar.diameter) || bar.diameter <= 0)) issues.push('Todo diámetro debe ser mayor que cero.');
  if (new Set(catalog.bars.map((bar) => bar.diameter)).size !== catalog.bars.length) issues.push('Hay diámetros repetidos.');
  return issues;
}

/**
 * The catalog as the design reads it, in its units: round bars, all of them available for bars and hoops.
 * Which one a place admits is the code's to say, not the catalog's.
 */
export function designBarCatalog(catalog: BarCatalog, materials: MaterialCatalog): ReinforcementCatalog {
  const issues = barCatalogIssues(catalog, materials);
  if (issues.length) throw new Error(`Catálogo ${catalog.name}: ${issues.join(' ')}`);
  const design: ReinforcementCatalog = {
    id: catalog.id, revision: '1',
    bars: catalog.bars.map((bar) => {
      const diameter = toDesign(bar.diameter, 'length');
      return { id: bar.name.trim(), diameter, area: Math.PI * diameter ** 2 / 4, longitudinal: true, transverse: true, available: true, preference: 0 };
    }),
  };
  validateCatalog(design);
  return design;
}

/** Catalogs whose bars are of a steel, so it cannot be deleted. */
export const barCatalogsUsing = (settings: Parameters<typeof barCatalogs>[0], materialId: string): string[] =>
  (settings.barCatalogs ?? []).filter((catalog) => catalog.steelId === materialId).map((catalog) => `Catálogo de barras ${catalog.name}`);

/** A typed length: a number or a fraction such as 3/8 or 1 1/4. */
export function parseLength(text: string): number | undefined {
  const match = text.trim().replace(',', '.').match(/^(?:(\d+(?:\.\d+)?)\s+)?(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/);
  if (!match) return undefined;
  const [, whole, top, bottom] = match;
  if (bottom !== undefined && Number(bottom) === 0) return undefined;
  if (whole !== undefined && bottom === undefined) return undefined;
  const value = Number(whole ?? 0) + (bottom === undefined ? Number(top) : Number(top) / Number(bottom));
  return Number.isFinite(value) ? value : undefined;
}

