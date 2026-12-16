import assert from 'node:assert/strict';
import test from 'node:test';

import { METRADOS_2010 } from '../dist/index.js';

test('the items of the Norma Técnica de Metrados as printed, with their parts', () => {
  assert.deepEqual([METRADOS_2010.columns.code, METRADOS_2010.columns.name], ['OE.2.3.7', 'COLUMNAS']);
  assert.deepEqual(METRADOS_2010.beams.steel, { code: 'OE.2.3.8.3', name: 'PARA LA ARMADURA DE ACERO', unit: 'kg' });
  assert.deepEqual(METRADOS_2010.ribbedSlabs.blocks, { code: 'OE.2.3.9.2.4', name: 'PARA LADRILLOS, BLOQUES HUECOS O ELEMENTOS LIVIANOS', unit: 'und' });
  assert.equal(METRADOS_2010.plainPlinths.steel, undefined, 'plain concrete has no steel');
  assert.deepEqual([METRADOS_2010.plainStripFootings.code, METRADOS_2010.plainStripFootings.unit], ['OE.2.2.1', 'm3']);
  assert.deepEqual([METRADOS_2010.confinedMasonry.code, METRADOS_2010.confinedMasonry.unit], ['OE.3.1.9', 'm2']);
});
