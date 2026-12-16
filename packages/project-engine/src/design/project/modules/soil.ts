import type { StructuralModule } from './contracts.js';

/**
 * Soils and foundations by RNE E.050 (2018): whatever the building is made of, it stands on the soil. It checks what
 * the foundation brings to the soil against what the soil study gives; the foundation's own design is concrete's.
 */
export const SOIL_MODULE: StructuralModule = {
  id: 'soil',
  name: 'Suelos y cimentaciones',
  norm: { code: 'E.050', edition: '2018' },
  materials: ['masonry', 'concrete', 'steel'],
  capabilities: [
    { id: 'pressures', label: 'Presiones en el suelo bajo cimientos corridos, con y sin sismo', status: 'available', detail: 'En Diseñar, Cimentación.' },
    { id: 'depth', label: 'Profundidad mínima de cimentación', status: 'available', detail: 'En Diseñar, Cimentación.' },
    { id: 'footings', label: 'Zapatas aisladas y combinadas', status: 'unavailable' },
    { id: 'settlements', label: 'Asentamientos y distorsión angular', status: 'unavailable', detail: 'Los da el estudio de suelos.' },
  ],
  stages: [],
};
