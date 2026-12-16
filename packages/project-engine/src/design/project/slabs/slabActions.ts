import { slabRegimeResolver, type SlabPanelRegime } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { builtLength } from '../designUnits.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';
import { planPanels, withSlabRegime } from '../slabPanels.js';
import { slabContinuity, slabStrips, type Axis } from './slabContinuity.js';
import { RIBBED_SIZES, SOLID_SIZES, ribbedWeight } from './slabSizing.js';

/** What a slab's result asks of the project, ready to apply: its name and the change. */
export interface SlabAction { label: string; apply(settings: ProjectSettings): ProjectSettings }

const isRibbed = (regime: SlabPanelRegime) => regime.type === 'unidirectional' && regime.construction !== 'solid';
/** A panel at another thickness, with the own weight that thickness has: E.020's for an aligerado, its concrete's for a solid one. */
export function withThickness(regime: SlabPanelRegime, height: number, concreteWeight: number): SlabPanelRegime {
  if (regime.type === 'bidirectional') return { ...regime, thickness: height };
  return { ...regime, thickness: height, selfWeightPerArea: regime.construction === 'solid' ? concreteWeight * height : ribbedWeight(height) };
}

/**
 * The change a slab's result asks for, where there is one the program can make:
 * - designed thicker than it is, because its deflection asks it (E.060 9.6): that thickness, in every panel its joists
 *   run on into, as a strip is designed with one section;
 * - a two-way panel the coefficients cannot design (E.060 13.7.1): solid one way, across its short span, as thick.
 */
export function slabAction(settings: ProjectSettings, record: ConfinementElementRecord): SlabAction | undefined {
  if (record.kind !== 'slab') return undefined;
  const id = record.id.slice(record.id.indexOf('/slab/') + '/slab/'.length), floor = settings.building.typicalFloor;
  const resolve = slabRegimeResolver(floor.slab, floor.slabAssignments ?? []), own = resolve(id), thickness = own.thickness ?? settings.building.slabThickness;
  const continuity = slabContinuity(planPanels(settings).map(({ id: panelId, label, points }) => ({ id: panelId, label, points }))), panel = continuity.find((item) => item.box.id === id);
  if (!panel) return undefined;
  const concrete = assignedMaterial(settings.materials, 'concrete').specificWeight, designed = record.slab?.height;
  if (designed !== undefined && designed > builtLength(thickness)) {
    const height = (isRibbed(own) ? RIBBED_SIZES.map((size) => size.height) : SOLID_SIZES).find((size) => builtLength(size) >= designed);
    if (height === undefined) return undefined;
    const members = own.type === 'unidirectional' ? stripOf(continuity, id, (other) => { const regime = resolve(other); return regime.type === 'unidirectional' && isRibbed(regime) === isRibbed(own) ? regime.spanDirection : undefined; }) : [id];
    return { label: `Cambiar a ${Math.round(height * 100)} cm`, apply: (current) => members.reduce((next, member) => withSlabRegime(next, member, withThickness(resolve(member), height, concrete)), current) };
  }
  if (record.status !== 'VERIFIED' && own.type === 'bidirectional' && /13\.7\.1/.test(record.message ?? '')) {
    const axis: Axis = panel.span.x <= panel.span.y ? 'x' : 'y';
    return { label: `Maciza unidireccional ${axis.toUpperCase()}`, apply: (current) => withSlabRegime(current, id, { type: 'unidirectional', construction: 'solid', spanDirection: axis, thickness, selfWeightPerArea: concrete * thickness }) };
  }
  return undefined;
}

/** The panels a one-way panel's joists run on into, itself among them. */
function stripOf(continuity: ReturnType<typeof slabContinuity>, id: string, axisOf: (id: string) => Axis | undefined): string[] {
  const axes = new Map(continuity.flatMap((item) => { const axis = axisOf(item.box.id); return axis ? [[item.box.id, axis] as const] : []; }));
  const strip = slabStrips(continuity, axes).find((item) => item.spans[item.own]?.id === id);
  return strip ? strip.spans.map((span) => span.id) : [id];
}
