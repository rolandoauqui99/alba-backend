import type { SlabPanelRegime } from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import { assignedMaterial } from '@app-alba/structural-core/materials/MaterialCatalog';
import { builtLength } from '../designUnits.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { planPanels, withSlabRegime } from '../slabPanels.js';
import { slabContinuity, slabStrips, type Axis } from './slabContinuity.js';
import { slabRecords } from './slabDesign.js';
import { RIBBED_SIZES, SOLID_SIZES, slabSizing, type SlabSizing, type SlabSystem } from './slabSizing.js';
import { withThickness } from './slabActions.js';

/** Rounds of design before the proposal is taken as it is: a strip made thicker can ask its neighbours to follow. */
const ROUNDS = 8;

/**
 * The sizes proposed for the slabs: each panel as slabSizing first sizes it, then designed, every level, and taken to
 * the thickness its design needs where the deflection asks more (E.060 9.6.2.1: thinner than Tabla 9.1 where the
 * deflections are calculated), until no panel asks more. What fails for another reason is left to the design to say.
 */
export function slabProposal(settings: ProjectSettings, system: SlabSystem): SlabSizing[] {
  let rows = slabSizing(settings, system);
  const concrete = assignedMaterial(settings.materials, 'concrete').specificWeight;
  const sizesOf = (regime: SlabPanelRegime) => regime.type === 'unidirectional' && regime.construction !== 'solid' ? RIBBED_SIZES.map((size) => size.height) : SOLID_SIZES;
  const at = (regime: SlabPanelRegime, height: number) => withThickness(regime, height, concrete);
  const continuity = slabContinuity(planPanels(settings).map(({ id, label, points }) => ({ id, label, points })));
  // The panels a panel's joists run on into, of the same construction: a strip is designed with one section, so a
  // thickness it needs is every one of theirs.
  const stripOf = (current: readonly SlabSizing[], id: string): readonly string[] => {
    const own = current.find((row) => row.id === id)?.proposed;
    if (!own || own.type !== 'unidirectional') return [id];
    const axes = new Map<string, Axis>(current.flatMap((row) => row.proposed.type === 'unidirectional' && (row.proposed.construction === 'solid') === (own.construction === 'solid') ? [[row.id, row.proposed.spanDirection] as const] : []));
    const strip = slabStrips(continuity, axes).find((item) => item.spans[item.own]?.id === id);
    return strip ? strip.spans.map((span) => span.id) : [id];
  };
  for (let round = 0; round < ROUNDS; round++) {
    const trial = rows.reduce((current, row) => withSlabRegime(current, row.id, row.proposed), settings), byId = new Map(rows.map((row) => [row.id, row]));
    const needed = new Map<string, number>();
    for (const record of slabRecords(trial)) {
      const id = record.id.slice(record.id.indexOf('/slab/') + '/slab/'.length), row = byId.get(id), designed = record.slab?.height;
      if (!row || designed === undefined || designed <= builtLength(row.proposed.thickness ?? 0)) continue;
      const height = sizesOf(row.proposed).find((size) => builtLength(size) >= designed);
      if (height !== undefined) for (const member of stripOf(rows, id)) needed.set(member, Math.max(needed.get(member) ?? 0, height));
    }
    const thicker = rows.filter((row) => (needed.get(row.id) ?? 0) > (row.proposed.thickness ?? 0) + 1e-9);
    if (!thicker.length) return rows;
    rows = rows.map((row) => thicker.includes(row) ? { ...row, proposed: at(row.proposed, needed.get(row.id)!) } : row);
  }
  return rows;
}
