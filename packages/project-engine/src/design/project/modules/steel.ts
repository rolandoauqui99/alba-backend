import type { StructuralModule } from './contracts.js';

/** Structural steel by RNE E.090. Nothing of it is implemented yet: peru-rne holds no E.090, so no edition is claimed. */
export const STEEL_MODULE: StructuralModule = {
  id: 'steel',
  name: 'Acero estructural',
  norm: { code: 'E.090' },
  materials: ['steel'],
  capabilities: [
    { id: 'beams', label: 'Vigas', status: 'unavailable' },
    { id: 'columns', label: 'Columnas', status: 'unavailable' },
    { id: 'braces', label: 'Arriostres', status: 'unavailable' },
  ],
  stages: [],
};
