import { NormRuleEngine } from '../../core/rules.js';

export const e060Rules = new NormRuleEngine({
  code: 'RNE-E.060',
  edition: '2009',
  legallyApprovedBy: 'DS 010-2009-VIVIENDA',
});

/** A load combination of E.060 9.2: its factors on the dead, live and seismic loads. */
export interface E060LoadCombination { readonly id: string; readonly dead: number; readonly live: number; readonly seismic: number }

/** E.060 9.2.1 (9-1) and 9.2.3 (9-4) and (9-5): gravity alone, and gravity with the earthquake either way. */
export const E060_2009_COMBINATIONS: readonly E060LoadCombination[] = Object.freeze([
  { id: '1,4 CM + 1,7 CV', dead: 1.4, live: 1.7, seismic: 0 },
  { id: '1,25 (CM + CV) + CS', dead: 1.25, live: 1.25, seismic: 1 },
  { id: '1,25 (CM + CV) − CS', dead: 1.25, live: 1.25, seismic: -1 },
  { id: '0,9 CM + CS', dead: 0.9, live: 0, seismic: 1 },
  { id: '0,9 CM − CS', dead: 0.9, live: 0, seismic: -1 },
]);
