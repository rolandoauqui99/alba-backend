import { defaultDesignConfiguration } from '@app-alba/masonry-design-integration';
import type { DesignConfiguration } from '@rolandoauqui99/masonry-design';
import { MASONRY_UI_UNITS } from '../../shared/masonry-contracts.js';
import { modelValueFrom } from '../../shared/units.js';
import { designFrom, toDesign } from './designUnits.js';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { designMaterials } from './materials.js';
import { catalogSteel, chosenBarCatalog, designBarCatalog } from './barCatalogs.js';
import type { ProjectSettings } from './ProjectDocument.js';

/**
 * What only the engineer can decide about confinement: everything else the project or the code fixes. Its lengths in
 * the units of the model, as the rest of the project.
 */
export interface ConfinementCriteria {
  /** Criteria kept before their lengths were in the units of the model had them in mm, and no version. */
  version?: 2;
  friction: 'untreated' | 'roughened';
  exposure: 'interior' | 'weather' | 'cast-against-soil' | 'fair-faced';
  /** Clear cover. */
  cover: number;
  /** How deep the columns enter the footing, while the foundation is not modelled. */
  footingEmbedment: number;
  /** The bar catalog the design uses; unset or gone, the first of the project. */
  barCatalog?: string;
  /**
   * A column where walls cross (E.070 26.1 a): one rectangle as large as every wall asks, or, as is usual on site,
   * an L, a T or a cross cast as one, a rectangle along each wall, designed with the whole of it.
   */
  intersections: ColumnShape;
  /**
   * The largest hoop the design may take: one that is bent by hand on site with its 135° hooks and fits the
   * core of a column cast against the masonry; ⅜" as is usual, 6 mm, ¼" or 8 mm where they suffice.
   */
  maxTieDiameter: number;
  /** Clear cover of the lintels: beams by E.060 7.7.1, 40 mm cast inside, whatever the confinement elements take. */
  lintelCover: number;
  /**
   * The columns above the first storey with the design of the same column there, as is built on site, verified for
   * their own storey; or each storey designed for its own demands. Unset, as the first storey.
   */
  columnsAsFirstStorey?: boolean;
}

export type ColumnShape = 'rectangular' | 'legs';

const mm = (value: number) => modelValueFrom(value, 'length', 'mm');
export const DEFAULT_CONFINEMENT_CRITERIA: ConfinementCriteria = {
  version: 2, friction: 'untreated', exposure: 'interior', cover: mm(25), footingEmbedment: mm(600), intersections: 'rectangular', maxTieDiameter: mm(9.525), lintelCover: mm(40),
};
/** The lengths of the criteria, the ones kept in mm before they were in the units of the model. */
const LENGTHS = ['cover', 'footingEmbedment', 'maxTieDiameter', 'lintelCover'] as const;
/** Nominal size of the coarse aggregate, ½" as is usual in confinement elements. */
const AGGREGATE = designFrom(12.5, 'mm');
/** Lightweight concrete stays under this specific weight, in kN/m³. */
const NORMAL_WEIGHT = 18;

export function confinementCriteria(settings: ProjectSettings): ConfinementCriteria {
  // Bars were once switched off one by one; the catalog now says which there are.
  const { unavailableBars: _before, ...saved } = (settings.confinementCriteria ?? {}) as Partial<ConfinementCriteria> & { unavailableBars?: unknown };
  // Kept before the units of the model: its lengths, in mm, read once in them.
  const lengths = saved.version === 2 ? {} : Object.fromEntries(LENGTHS.flatMap((key) => saved[key] === undefined ? [] : [[key, mm(saved[key])]]));
  return { ...DEFAULT_CONFINEMENT_CRITERIA, ...saved, ...lengths, version: 2 };
}

/** The catalog with hoops only of the bars up to the diameter given; all of them stay as vertical steel. */
const withTiesUpTo = (catalog: DesignConfiguration['catalog'], diameter: number): DesignConfiguration['catalog'] =>
  ({ ...catalog, bars: catalog.bars.map((bar) => ({ ...bar, transverse: bar.transverse && bar.diameter <= diameter * (1 + 1e-9) })) });

/** The design configuration of every element: the engineer's decisions, the project's materials and fixed values for the rest. */
export function criteriaConfiguration(settings: ProjectSettings): DesignConfiguration {
  const criteria = confinementCriteria(settings), base = defaultDesignConfiguration(MASONRY_UI_UNITS);
  const bars = chosenBarCatalog(settings, criteria.barCatalog);
  const normalWeight = assignedMaterial(settings.materials, 'concrete').specificWeight >= NORMAL_WEIGHT;
  return {
    ...base,
    materials: designMaterials(settings.materials, normalWeight, catalogSteel(bars, settings.materials)),
    context: { ...base.context, friction: criteria.friction, exposure: criteria.exposure, cover: toDesign(criteria.cover, 'length'), aggregateSize: AGGREGATE,
      anchorage: { ...base.context.anchorage, footingEmbedment: toDesign(criteria.footingEmbedment, 'length') } },
    catalog: withTiesUpTo(designBarCatalog(bars, settings.materials), toDesign(criteria.maxTieDiameter, 'length')),
  };
}
