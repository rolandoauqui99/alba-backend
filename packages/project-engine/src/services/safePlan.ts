import type { SafeFoundationModel, SafePatternKind, SafePoint } from '../shared/safe.js';

/**
 * What the export does in SAFE, one step at a time, as data: built from the model without the program, checked by
 * tests, and run later by the runner against the API. The enum values are SAFEv1's (SAFE 20.3), named where used.
 */
export type SafeOperation =
  | { kind: 'new-model' }
  | { kind: 'material'; name: string; strength: number; modulus: number; poisson: number; thermal: number; unitWeight: number }
  | { kind: 'slab-section'; name: string; material: string; thickness: number }
  | { kind: 'frame-section'; name: string; material: string; depth: number; width: number }
  | { kind: 'area-spring'; name: string; modulus: number }
  | { kind: 'area'; name: string; outline: readonly SafePoint[]; section: string; spring: string }
  | { kind: 'opening'; name: string; outline: readonly SafePoint[] }
  | { kind: 'frame'; name: string; start: SafePoint; end: SafePoint; section: string }
  | { kind: 'pattern'; name: string; type: number; selfWeight: number }
  | { kind: 'area-load'; area: string; pattern: string; value: number }
  | { kind: 'frame-load'; frame: string; pattern: string; start: number; end: number }
  | { kind: 'combination'; name: string; factors: readonly { pattern: string; factor: number }[] };

/** SAFEv1.eLoadPatternType. */
export const LOAD_PATTERN_TYPES: Readonly<Record<SafePatternKind, number>> = { dead: 1, live: 3, seismic: 5 };

/**
 * The operations that build the model in an empty SAFE model: materials and sections first, then the soil's springs,
 * the footings with their openings, the frames on them, the patterns, their loads and the combinations; each one named
 * before anything refers to it.
 */
export function safeOperations(model: SafeFoundationModel): SafeOperation[] {
  return [
    { kind: 'new-model' },
    ...model.concretes.map((item): SafeOperation => ({ kind: 'material', ...item })),
    { kind: 'slab-section', name: model.footing.section, material: model.footing.material, thickness: model.footing.thickness },
    ...model.sections.map((item): SafeOperation => ({ kind: 'frame-section', ...item })),
    { kind: 'area-spring', name: model.soil.name, modulus: model.soil.subgradeModulus },
    ...model.footing.areas.flatMap((area): SafeOperation[] => [
      { kind: 'area', name: area.name, outline: area.outline, section: model.footing.section, spring: model.soil.name },
      ...area.holes.map((hole): SafeOperation => ({ kind: 'opening', name: hole.name, outline: hole.outline })),
    ]),
    ...model.frames.map((frame): SafeOperation => ({ kind: 'frame', name: frame.name, start: frame.start, end: frame.end, section: frame.section })),
    ...model.patterns.map((pattern): SafeOperation => ({ kind: 'pattern', name: pattern.name, type: LOAD_PATTERN_TYPES[pattern.kind], selfWeight: pattern.selfWeight })),
    ...model.areaLoads.map((load): SafeOperation => ({ kind: 'area-load', ...load })),
    ...model.frameLoads.map((load): SafeOperation => ({ kind: 'frame-load', ...load })),
    ...model.combinations.map((combination): SafeOperation => ({ kind: 'combination', name: combination.name, factors: combination.factors })),
  ];
}
