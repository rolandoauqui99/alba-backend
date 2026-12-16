import { assignedMaterial, findMaterial, type MaterialCatalog } from '@app-alba/structural-core/materials/MaterialCatalog';
import { modelValueFrom } from '../../../shared/units.js';
import { catalogSteel, chosenBarCatalog, type BarCatalog, type BarSize } from '../barCatalogs.js';

/**
 * How the slabs are built and what their design takes, besides what each panel sets (its kind, its direction, its
 * thickness and, one way, its own weight). The ribs of the aligerado, as E.020 Anexo 1 gives its weights for: 0,10 m
 * wide at 0,40 m between axes under a 0,05 m topping. Their concrete, of the material catalog; their bars, of one of
 * the project's bar catalogs, whose steel is theirs: the bars along the span to choose from and the bar across for
 * shrinkage and temperature, by name. The cover; whether they carry partitions their deflection would harm (Tabla 9.2),
 * and the share of the live load that lasts (9.6.2.5). Model units.
 */
export interface SlabSettings {
  ribWidth: number;
  ribSpacing: number;
  topping: number;
  /** The length of a block along the ribs: 0,30 m, the usual ladrillo de techo; its width the bay's, between the ribs. */
  blockLength: number;
  /** A concrete of the material catalog; the one assigned to concrete when none is chosen or it is gone. */
  concrete?: string;
  /** A bar catalog of the project; the first when none is chosen or it is gone. */
  barCatalog?: string;
  /** The bars along the span, by name; those of 3/8" and over when none is chosen. */
  bars?: readonly string[];
  /** The bar across, by name; the smallest of the catalog when none is chosen. */
  temperatureBar?: string;
  /** E.060 7.7.1 c: 20 mm for slabs not exposed to the weather nor in contact with the soil. */
  cover: number;
  fragile: boolean;
  sustainedLive: number;
  /**
   * The panels, by id, whose openings the engineer accepts: E.060 13.4.1 admits an opening in a slab on walls or beams
   * only where analysis shows its strength and service hold, an analysis that is the engineer's and not the program's.
   */
  acceptedOpenings?: readonly string[];
}

export const DEFAULT_SLABS: SlabSettings = {
  ribWidth: modelValueFrom(0.1, 'length', 'm'), ribSpacing: modelValueFrom(0.4, 'length', 'm'), topping: modelValueFrom(0.05, 'length', 'm'),
  blockLength: modelValueFrom(0.3, 'length', 'm'), cover: modelValueFrom(20, 'length', 'mm'), fragile: true, sustainedLive: 0.25,
};

/** The project's slab settings, or the defaults where it sets none. */
export const slabsOf = (settings: { slabs?: Partial<SlabSettings> }): SlabSettings => ({ ...DEFAULT_SLABS, ...settings.slabs });

/** A bar of 3/8" and over, the least a rib is reinforced with when the bars are not chosen. */
const SMALLEST_MAIN = modelValueFrom(9.5, 'length', 'mm');

/** What the slabs are made of, as the project's catalogs have it: f'c, fy, the bars along the span, the smallest first, and the bar across. */
export interface SlabMaterials { concreteStrength: number; steelYield: number; catalog: BarCatalog; bars: readonly BarSize[]; temperature: BarSize }
export function slabMaterials(settings: { slabs?: Partial<SlabSettings>; materials: MaterialCatalog; barCatalogs?: readonly BarCatalog[] }): SlabMaterials {
  const slabs = slabsOf(settings), chosen = slabs.concrete ? findMaterial(settings.materials, slabs.concrete) : undefined;
  const concrete = chosen?.kind === 'concrete' ? chosen : assignedMaterial(settings.materials, 'concrete');
  const catalog = chosenBarCatalog(settings, slabs.barCatalog), steel = catalogSteel(catalog, settings.materials);
  const sorted = [...catalog.bars].sort((a, b) => a.diameter - b.diameter);
  const named = slabs.bars?.length ? sorted.filter((bar) => slabs.bars!.includes(bar.name)) : [];
  const bars = named.length ? named : sorted.filter((bar) => bar.diameter >= SMALLEST_MAIN - 1e-9);
  if (!bars.length) throw new Error(`Catálogo ${catalog.name}: no tiene barras para las losas.`);
  const temperature = sorted.find((bar) => bar.name === slabs.temperatureBar) ?? sorted[0]!;
  return { concreteStrength: concrete.compressiveStrength, steelYield: steel.yieldStrength, catalog, bars, temperature };
}
