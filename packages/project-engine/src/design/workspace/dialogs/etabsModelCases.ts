import type { EtabsOpenModel } from '../../../shared/contracts.js';

/** The results shown at first: those of the combinations, or of the cases when none has them. */
export const firstCases = (model: EtabsOpenModel): string[] => {
  const ready = model.cases.filter((item) => item.ready), combos = ready.filter((item) => item.kind === 'combo');
  return [...(combos.length ? combos : ready.filter((item) => item.kind === 'case')), ...ready.filter((item) => item.kind === 'modal')].map((item) => item.name);
};
