import type { NormativeSource } from '../../core/types.js';
import { NormRuleEngine } from '../../core/rules.js';

/** E.050 Suelos y Cimentaciones as modified by RM 406-2018-VIVIENDA, published in El Peruano on 3 December 2018. */
export const E050_2018_SOURCE: NormativeSource = Object.freeze({
  code: 'RNE-E.050',
  edition: '2018',
  status: 'inForce',
  legalInstrument: 'RM 406-2018-VIVIENDA',
  officialRegistryUrl: 'https://cdn.www.gob.pe/uploads/document/file/2366655/54%20E.050%20SUELOS%20Y%20CIMENTACIONES%20RM%20N%C2%B0%20406-2018-VIVIENDA.pdf',
  publicationSha256: '3E4B2DF1BAB9E6B6D7450A5B6C8BCD59B58922BA59A949270D3448C91FB4FC43',
});

export const e050Rules = new NormRuleEngine({
  code: 'RNE-E.050',
  edition: '2018',
  legallyApprovedBy: 'RM 406-2018-VIVIENDA',
});

/** Canonical units of the E.050 rules: metres, kilonewtons and megapascals, as the rest of the package. */
export const E050_2018_UNITS = Object.freeze({ length: 'm', force: 'kN', stress: 'MPa', moment: 'kN-m' });
