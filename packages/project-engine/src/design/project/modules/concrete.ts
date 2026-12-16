import type { StructuralModule } from './contracts.js';

/**
 * Reinforced concrete by RNE E.060 (2009). What it does today is the design of rectangular lintels, and it does it
 * inside the confinement design of the masonry flow (masonry-design-integration's RneE060RulesAdapter): no stage of
 * its own, nothing repeated. Its other elements are not designed yet, and say so.
 */
export const CONCRETE_MODULE: StructuralModule = {
  id: 'concrete',
  name: 'Concreto armado',
  norm: { code: 'E.060', edition: '2009' },
  materials: ['concrete'],
  capabilities: [
    { id: 'lintels', label: 'Dinteles rectangulares', status: 'available', detail: 'En Diseño de confinamientos (paso 8).' },
    { id: 'strip-footings', label: 'Cimientos corridos de concreto simple, ciclópeo o armado', status: 'available', detail: 'En Diseñar, Cimentación.' },
    { id: 'plinths', label: 'Sobrecimientos de concreto simple, ciclópeo o armado', status: 'available', detail: 'En Diseñar, Cimentación.' },
    { id: 'beams', label: 'Vigas', status: 'unavailable' },
    { id: 'columns', label: 'Columnas de pórtico', status: 'unavailable' },
    { id: 'walls', label: 'Placas y muros estructurales', status: 'unavailable' },
    { id: 'slabs', label: 'Losas aligeradas y macizas', status: 'available', detail: 'En Diseño de confinamientos (paso 8); sus datos en Diseñar, Losas.' },
  ],
  stages: [],
};
