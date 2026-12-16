import { E060TwoWaySlab2009 } from '@app-alba/peru-rne';
import { slabRegimeResolver, type SlabPanelRegime } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { MODEL_UNITS, modelValueFrom, modelValueIn } from '../../../shared/units.js';
import { measured, planObjects } from '../geometry.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { planPanels } from '../slabPanels.js';
import { slabContinuity, type Axis, type PanelContinuity, type SlabStrip } from './slabContinuity.js';
import { slabMaterials } from './slabSettings.js';

/**
 * The first sizes of the slabs, before they are designed: what each panel is built as and how thick, by E.060 (2009)
 * and E.020. Each starts at the thinnest usual size its rules allow; the design (slabProposal) takes it thicker only
 * where its deflection asks, as 9.6.2.1 allows a thinner slab than Tabla 9.1 where the deflections are calculated.
 */

const metres = (value: number) => modelValueFrom(value, 'length', 'm'), kilopascals = (value: number) => modelValueFrom(value, 'stress', 'kPa');
/** E.020 Anexo 1: aligerados of 0,10 m ribs at 0,40 m under a 0,05 m topping, their thickness and own weight. */
export const RIBBED_SIZES: readonly { height: number; weight: number }[] = ([[0.17, 2.8], [0.2, 3], [0.25, 3.5], [0.3, 4.2]] as const).map(([height, weight]) => ({ height: metres(height), weight: kilopascals(weight) }));
/** The usual thicknesses of a solid slab. */
export const SOLID_SIZES: readonly number[] = [0.12, 0.15, 0.17, 0.2, 0.25].map(metres);
/** The own weight of an aligerado as E.020 gives it, between its thicknesses in proportion. */
export function ribbedWeight(height: number): number {
  const sizes = RIBBED_SIZES, above = sizes.findIndex((size) => size.height >= height - 1e-9);
  if (above === 0) return sizes[0]!.weight * height / sizes[0]!.height;
  if (above < 0) return sizes.at(-1)!.weight * height / sizes.at(-1)!.height;
  const low = sizes[above - 1]!, high = sizes[above]!;
  return low.weight + (high.weight - low.weight) * (height - low.height) / (high.height - low.height);
}

/** The thickness the walls around the slabs most often have: the support a panel's end is taken to stand on where no panel is beyond it. */
export function supportWidth(settings: ProjectSettings): number {
  const widths = planObjects(settings).filter((object) => !object.excluded && object.category === 'wall').flatMap((object) => { const m = measured(object); return m ? [m.thickness] : []; }).sort((a, b) => a - b);
  return widths.length ? widths[Math.floor(widths.length / 2)]! : 0.15;
}

/** The spans of a strip centre to centre: each panel's between the faces of its supports, plus half of each support. */
export function stripSpans(strip: SlabStrip, support: number): number[] {
  const gaps = strip.spans.map((span, i) => i ? span.from - strip.spans[i - 1]!.to : support).concat(support);
  return strip.spans.map((span, i) => span.to - span.from + (gaps[i]! + gaps[i + 1]!) / 2);
}

const twoWay = new E060TwoWaySlab2009(MODEL_UNITS.units);

export type SlabSystem = 'ribbed' | 'solid';
/** A panel's proposed size: what it is now, as assigned, and what is proposed. */
export interface SlabSizing { id: string; label: string; current: SlabPanelRegime; proposed: SlabPanelRegime }

const shortAxis = (panel: PanelContinuity): Axis => panel.span.x <= panel.span.y ? 'x' : 'y';
/** The first of the sizes no thinner than asked, or the thickest. */
const sizeFor = (sizes: readonly number[], asked: number) => sizes.find((size) => size >= asked - 1e-9) ?? sizes.at(-1)!;

/**
 * E.060 13.7.1: a panel the coefficients design in two ways. Rectangular, its spans centre to centre within two of each
 * other (13.7.1.2), and those of the panels beside it within a third of the longer, each way (13.7.1.3).
 */
function twoWayFits(panel: PanelContinuity, byId: ReadonlyMap<string, PanelContinuity>, support: number): boolean {
  if (!panel.box.rectangular) return false;
  const gap = (side: 'x-' | 'x+' | 'y-' | 'y+') => panel.neighbours[side][0]?.gap ?? support;
  const centre = (axis: Axis) => panel.span[axis] + (gap(`${axis}-`) + gap(`${axis}+`)) / 2;
  const [a, b] = [centre('x'), centre('y')];
  if (Math.max(a, b) > 2 * Math.min(a, b)) return false;
  return (['x', 'y'] as const).every((axis) => [...panel.neighbours[`${axis}-`], ...panel.neighbours[`${axis}+`]].every((neighbour) => {
    const other = byId.get(neighbour.id);
    if (!other) return true;
    const own = centre(axis), theirs = other.span[axis] + support;
    return Math.abs(own - theirs) <= Math.max(own, theirs) / 3 + 1e-9;
  }));
}

/**
 * The first size of every panel of the floor for the system chosen. An aligerado spans its short way, at the thinnest
 * size E.020 gives a weight for. Solid, a panel the coefficients can design (13.7.1) spans both ways, at the least
 * thickness 9.6.3.3 asks; any other spans its short way, at the thinnest usual size.
 */
export function slabSizing(settings: ProjectSettings, system: SlabSystem): SlabSizing[] {
  const outlines = planPanels(settings);
  if (!outlines.length) return [];
  const floor = settings.building.typicalFloor, resolve = slabRegimeResolver(floor.slab, floor.slabAssignments ?? []);
  const continuity = slabContinuity(outlines.map(({ id, label, points }) => ({ id, label, points }))), byId = new Map(continuity.map((item) => [item.box.id, item]));
  const support = supportWidth(settings), fy = slabMaterials(settings).steelYield, concrete = assignedMaterial(settings.materials, 'concrete').specificWeight;
  const current = (id: string): SlabPanelRegime => { const regime = resolve(id); return regime.thickness === undefined ? { ...regime, thickness: settings.building.slabThickness } : regime; };
  return continuity.map((panel): SlabSizing => {
    const { box, span } = panel, base = { id: box.id, label: box.label, current: current(box.id) };
    if (system === 'ribbed') { const { height, weight } = RIBBED_SIZES[0]!; return { ...base, proposed: { type: 'unidirectional', spanDirection: shortAxis(panel), thickness: height, selfWeightPerArea: weight } }; }
    if (twoWayFits(panel, byId, support)) return { ...base, proposed: { type: 'bidirectional', thickness: sizeFor(SOLID_SIZES, twoWay.minimumHeight(Math.max(span.x, span.y), Math.min(span.x, span.y), fy)) } };
    const height = SOLID_SIZES[0]!;
    return { ...base, proposed: { type: 'unidirectional', construction: 'solid', spanDirection: shortAxis(panel), thickness: height, selfWeightPerArea: concrete * height } };
  });
}

/**
 * A panel's system and size as it is written: "Aligerado X 0.20 m", "Maciza Y 0.15 m", "Maciza en dos direcciones
 * 0.12 m"; the thickness as `length` writes it, in the project's unit, or else in centimetres.
 */
export function slabRegimeText(regime: SlabPanelRegime, length: (value: number) => string = (value) => `${Math.round(modelValueIn(value, 'length', 'cm'))} cm`): string {
  const cm = regime.thickness === undefined ? '' : ` ${length(regime.thickness)}`;
  if (regime.type === 'bidirectional') return `Maciza en dos direcciones${cm}`;
  return `${regime.construction === 'solid' ? 'Maciza' : 'Aligerado'} ${regime.spanDirection.toUpperCase()}${cm}`;
}
