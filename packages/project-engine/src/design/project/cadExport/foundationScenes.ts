import type { CadScene } from '../../../shared/cadScene.js';
import { designIn, fromDesign } from '../designUnits.js';
import type { FoundationDetail } from '../foundations/foundationDesign.js';
import type { ConfinementElementRecord } from '../ProjectDocument.js';
import { CONFINEMENT_LAYERS, dimensionStyle, type CadExportSettings } from './cadExportSettings.js';
import type { TitledScene } from './layout.js';
import { SceneDraft, linearDimension } from './planScenes.js';

/** A foundation as it is built: its section and its steel, and the walls that have it. */
export interface FoundationType { code: string; detail: FoundationDetail; walls: readonly string[] }

const mm = (value: number) => Math.round(designIn(value, 'mm'));
/** What makes two foundations one type: the sizes and steel of their section, not the beams that tie them. */
const sectionKey = ({ footing, plinth }: FoundationDetail) => JSON.stringify([footing.kind, footing.width, footing.thickness, footing.cover, footing.bar?.diameter, footing.bar?.spacing,
  plinth.kind, plinth.width, plinth.height, plinth.cover, plinth.bars?.diameter, plinth.bars?.count, plinth.stirrup, plinth.stirrupSpacing]);

/** The foundations designed, one type for each section, CC-1 the one of the most walls. */
export function foundationTypes(records: readonly ConfinementElementRecord[]): FoundationType[] {
  const groups = new Map<string, { detail: FoundationDetail; walls: string[] }>();
  for (const record of records) {
    if (record.status !== 'VERIFIED' || !record.foundation) continue;
    const key = sectionKey(record.foundation), group = groups.get(key) ?? { detail: record.foundation, walls: [] };
    group.walls.push(...(record.walls ?? [record.wallId]));
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.walls.length - a.walls.length).map((group, n) => ({ code: `CC-${n + 1}`, detail: group.detail, walls: [...new Set(group.walls)] }));
}

/**
 * The section of a foundation type at true size, in metres: the footing on the soil and the sobrecimiento centred on
 * it, the bars of whichever is reinforced and the hoop of the sobrecimiento, their sizes dimensioned and their steel
 * called out.
 */
export function foundationDetailScene(type: FoundationType, settings: CadExportSettings): CadScene {
  const { footing, plinth } = type.detail, m = (value: number) => fromDesign(value, 'length');
  const B = m(footing.width), T = m(footing.thickness), b = m(plinth.width), H = m(plinth.height), h = settings.textHeight * .3;
  const draft = new SceneDraft(), layers = CONFINEMENT_LAYERS, concrete = draft.on(layers.foundation), bars = draft.on(layers.bars), hoops = draft.on(layers.hoops), text = draft.on(layers.texts);
  draft.add({ kind: 'polyline', layer: concrete, points: [{ x: -B / 2, y: 0 }, { x: B / 2, y: 0 }, { x: B / 2, y: T }, { x: -B / 2, y: T }], closed: true });
  draft.add({ kind: 'polyline', layer: concrete, points: [{ x: -b / 2, y: T }, { x: b / 2, y: T }, { x: b / 2, y: T + H }, { x: -b / 2, y: T + H }], closed: true });
  // The footing's bars across it at their spacing, their cover to the soil.
  if (footing.bar) {
    const cover = m(footing.cover), d = m(footing.bar.diameter), reach = B - 2 * cover, count = Math.floor(reach / m(footing.bar.spacing)) + 1;
    for (let n = 0; n < count; n++) draft.add({ kind: 'circle', layer: bars, center: { x: -B / 2 + cover + reach * n / Math.max(1, count - 1), y: cover + d / 2 }, radius: d / 2 });
  }
  // The sobrecimiento's bars at the corners of its hoop.
  if (plinth.bars) {
    const cover = m(plinth.cover), tie = m(plinth.stirrup ?? 0), d = m(plinth.bars.diameter), inset = cover + tie + d / 2;
    if (tie > 0) draft.add({ kind: 'polyline', layer: hoops, points: [{ x: -b / 2 + cover + tie / 2, y: T + cover + tie / 2 }, { x: b / 2 - cover - tie / 2, y: T + cover + tie / 2 }, { x: b / 2 - cover - tie / 2, y: T + H - cover - tie / 2 }, { x: -b / 2 + cover + tie / 2, y: T + H - cover - tie / 2 }], closed: true });
    for (const x of [-b / 2 + inset, b / 2 - inset]) for (const y of [T + inset, T + H - inset]) draft.add({ kind: 'circle', layer: bars, center: { x, y }, radius: d / 2 });
  }
  const dims = draft.on(layers.dimensions), gap = Math.max(B, T + H) * .12, style = dimensionStyle(settings, h, 3);
  linearDimension(draft, dims, { x: -B / 2, y: 0 }, { x: B / 2, y: 0 }, -gap, style);
  linearDimension(draft, dims, { x: -b / 2, y: T + H }, { x: b / 2, y: T + H }, gap, style);
  linearDimension(draft, dims, { x: -B / 2, y: 0 }, { x: -B / 2, y: T }, gap, style);
  linearDimension(draft, dims, { x: -b / 2, y: T }, { x: -b / 2, y: T + H }, gap + (B - b) / 2, style);
  // What each is, on the right.
  const right = B / 2 + gap, called = (y: number, from: { x: number; y: number }, words: string) => {
    draft.add({ kind: 'line', layer: text, from, to: { x: right, y } });
    draft.add({ kind: 'text', layer: text, at: { x: right + h * .3, y }, height: h, text: words, align: 'left' });
  };
  called(T / 2, { x: B / 4, y: T / 2 }, `Cimiento ${footing.kind === 'plain' ? 'de concreto simple' : footing.bar ? `Ø ${mm(footing.bar.diameter)} mm @ ${mm(footing.bar.spacing)} mm` : 'de concreto armado'}`);
  called(T + H / 2, { x: b / 4, y: T + H / 2 }, `Sobrecimiento ${plinth.bars ? `${plinth.bars.count} Ø ${mm(plinth.bars.diameter)} mm${plinth.stirrup && plinth.stirrupSpacing ? `, □ Ø ${mm(plinth.stirrup)} mm @ ${mm(plinth.stirrupSpacing)} mm` : ''}` : 'de concreto simple'}`);
  draft.add({ kind: 'text', layer: text, at: { x: 0, y: -gap * 2.2 }, height: h, text: type.walls.join(', '), align: 'middle-center' });
  return draft.scene();
}

/** Every foundation type, titled with its code and its section. */
export function foundationDrawings(records: readonly ConfinementElementRecord[], settings: CadExportSettings): TitledScene[] {
  return foundationTypes(records).map((type) => ({ title: `${type.code} cimiento ${mm(type.detail.footing.width)} × ${mm(type.detail.footing.thickness)}, sobrecimiento ${mm(type.detail.plinth.width)} × ${mm(type.detail.plinth.height)}`, scene: foundationDetailScene(type, settings) }));
}
