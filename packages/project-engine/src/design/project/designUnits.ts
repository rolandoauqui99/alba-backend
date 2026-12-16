import type { ConsistentDimension, UnitFor } from '@app-alba/engineering-units';
import { MASONRY_UI_SYSTEM } from '../../shared/masonry-contracts.js';
import { MODEL_UNITS, modelValueFrom, modelValueIn } from '../../shared/units.js';
import type { ConfinementDetail } from './confinementDetail.js';

/**
 * The units the designs of the project are run and kept in: the confinement design engine's, and the details of the
 * confinements and the foundations it is kept with. Said once, here; everything else of the project is in the units of
 * the model, and crosses into these only through the conversions below.
 */
export const DESIGN_UNITS = MASONRY_UI_SYSTEM;

/** A value of the model, as the designs take it. */
export const toDesign = (value: number, dimension: ConsistentDimension): number => MODEL_UNITS.convertTo(value, dimension, DESIGN_UNITS);
/** A value of a design, in the units of the model. */
export const fromDesign = (value: number, dimension: ConsistentDimension): number => DESIGN_UNITS.convertTo(value, dimension, MODEL_UNITS);
/** A length of a design in the unit it is written in: a detail in mm, a spacing in cm. */
export const designIn = (value: number, unit: UnitFor<'length'>): number => modelValueIn(fromDesign(value, 'length'), 'length', unit);
/** A length written in a unit, as a design keeps it. */
export const designFrom = (value: number, unit: UnitFor<'length'>): number => toDesign(modelValueFrom(value, 'length', unit), 'length');
/** A length of the model as the designs take it, to the millimetre it is built to. */
export const builtLength = (value: number): number => designFrom(Math.round(modelValueIn(value, 'length', 'mm')), 'mm');

/**
 * A confinement detail in the units of the model: what the plan, the 3D view, the BIM and CAD models draw from. Marked,
 * so that a detail as the design keeps it cannot be drawn by mistake, nor one converted be converted again.
 */
export interface ModelConfinementDetail extends ConfinementDetail { readonly inModelUnits: true }

/** The detail of a design in the units of the model: every length of it, once; the names and angles as they are. */
export function modelDetail(detail: ConfinementDetail): ModelConfinementDetail {
  const length = (value: number) => fromDesign(value, 'length');
  const point = ({ x, y }: { x: number; y: number }) => ({ x: length(x), y: length(y) });
  const { section, stirrup } = detail;
  return {
    inModelUnits: true,
    section: { ...section, width: length(section.width), depth: length(section.depth),
      ...(section.joined ? { joined: section.joined.map((part) => ({ ...part, x: length(part.x), y: length(part.y), width: length(part.width), depth: length(part.depth) })) } : {}) },
    length: length(detail.length),
    ...(detail.cover === undefined ? {} : { cover: length(detail.cover) }),
    bars: detail.bars.map((bar) => ({ ...bar, diameter: length(bar.diameter), ...point(bar) })),
    ...(detail.anchorage ? { anchorage: detail.anchorage.map(({ ld, ldh, start, end }) => ({ ld: length(ld), ldh: length(ldh),
      start: { ...start, available: length(start.available) }, end: { ...end, available: length(end.available) } })) } : {}),
    ...(detail.lap === undefined ? {} : { lap: length(detail.lap) }),
    stirrup: {
      ...stirrup, diameter: length(stirrup.diameter), bendInsideDiameter: length(stirrup.bendInsideDiameter),
      ...(stirrup.hookTail === undefined ? {} : { hookTail: length(stirrup.hookTail) }),
      centerline: stirrup.centerline.map(point),
      ...(stirrup.joined ? { joined: stirrup.joined.map((hoop) => hoop.map(point)) } : {}),
      zones: stirrup.zones.map((zone) => ({ from: length(zone.from), to: length(zone.to), spacing: length(zone.spacing) })),
      positions: stirrup.positions.map(length),
    },
  };
}
