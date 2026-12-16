import type { NormativeSource } from '../../core/types.js';
import { NormRuleEngine } from '../../core/rules.js';

/**
 * RNE E.030 as approved by RM 355-2018-VIVIENDA, its text published in El Peruano on 7 December 2018 (separata
 * especial), with the material errors of articles 11, 12, 16 and 27 rectified by RM 043-2019-VIVIENDA, none of which
 * changes a value. Superseded by RM 183-2026-VIVIENDA; projects already in course may still follow it.
 *
 * The hash is that of the copy read, construccion.org's: the PDF signed by Editora Perú, with a banner of ICG added.
 */
export const E030_2018_SOURCE: NormativeSource = Object.freeze({
  code: 'RNE-E.030',
  edition: '2018',
  status: 'superseded',
  legalInstrument: 'RM 355-2018-VIVIENDA',
  amendedBy: ['RM 043-2019-VIVIENDA'],
  officialRegistryUrl: 'https://busquedas.elperuano.pe/dispositivo/SE/1720685-1',
  publicationSha256: '183168FD6593D7255B924D2E14911FF0583E5914E457537A0E07C938CD7222AC',
});

export const e030Rules2018 = new NormRuleEngine({
  code: 'RNE-E.030',
  edition: '2018',
  legallyApprovedBy: 'RM 355-2018-VIVIENDA',
});
