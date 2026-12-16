import { e030_2018 } from './edition-2018/E030_2018.js';
import { e030_2026, type E030_2026 } from './edition-2026/E030_2026.js';

/**
 * What the program reads of an edition of E.030: its source, zoning, hazard, buildings, seismic weight, static,
 * modal spectral and time-history analyses, drifts and the rest. Every edition gives the same members; how each
 * computes them, and which articles it cites, is its own.
 */
export type E030Edition = { readonly [Member in keyof E030_2026]: E030_2026[Member] };

/** The editions of E.030 the program implements, each verified against its official text. */
const EDITIONS = { '2026': e030_2026, '2018': e030_2018 } as const satisfies Readonly<Record<string, E030Edition>>;
export type E030EditionId = keyof typeof EDITIONS;
export const E030_EDITION_IDS = Object.keys(EDITIONS) as readonly E030EditionId[];
/** The edition in force: the one a new project starts with, and the one projects saved before editions were chosen keep. */
export const CURRENT_E030_EDITION: E030EditionId = '2026';

export function isE030EditionId(value: unknown): value is E030EditionId {
  return typeof value === 'string' && Object.hasOwn(EDITIONS, value);
}

/** The edition a project is designed with. An id the program does not implement is an error, never a silent fallback. */
export function e030Edition(id: E030EditionId): E030Edition {
  if (!isE030EditionId(id)) throw new Error(`La edición ${String(id)} de la E.030 no está implementada.`);
  return EDITIONS[id];
}
