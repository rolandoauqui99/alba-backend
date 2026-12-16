import type { ConnectToEtabsOptions } from 'csi-ts';
import type { EtabsProjectConfiguration } from '../../dist/index.js';
import { execution } from './02-execution.ts';
import { RgbColor } from '../../dist/index.js';
/** Reuse an open ETABS instance, or start ETABS when closed. */
export const connection: ConnectToEtabsOptions = {
  attachOnly: false,
  requestTimeoutMs: 120000,
};

export const etabs: EtabsProjectConfiguration = {
  groups: {
    categories: {
      // walls: { name: 'MUROS', color: 'orange' },
      // wallsX: { name: 'MUROSX', color: 'orange' },
      // wallsY: { name: 'MUROSY', color: 'green' },
      // lintels: { name: 'DINTELES', color: 'yellow' },
      // soleras: { name: 'SOLERAS', color: 'blue' },
    },
    byLevel: { name: 'STORY_{level}', color: 'silver' },
    byWall: false, // Or { name: 'MURO_{tag}' } to select a wall across all levels.
    // custom: [{ name: 'MUROS_PRINCIPALES', select: { categories: ['walls'], wallTags: ['M1X', 'M2Y'] } }],
  },
  results: {
    detailed: true,
  },
  grid: {
    name: 'G1',
    automatic: 'wall-nodes', // Interseccion en cada frame de muro; 'wall-axes': solo ejes longitudinales.
  },
  appearance: {
    displayUnits: execution.reportUnits,
    colors: {
      walls: 'orange',
      lintels: new RgbColor(0, 80, 180),
      soleras: new RgbColor(180, 40, 90),
    },
  },
  reinforcement: {
    beamCover: 0.04,
    columnCover: 0.025,
    tieSpacing: 0.10,
  },
  names: {
    materials: {
      masonry: "ALBAÑILERIA",
      concrete: "Concreto fc 210",
      // masonry: 'Albanileria fm 65',
      // concrete: 'Concreto fc 175',
    },
    sections: {
      lintels: "VIGA-DINTEL",
      soleras: "VIGA-SOLERA",   
      // walls: { M1X: 'Seccion muro M1X', M2Y: 'Seccion muro M2Y' },
      // Default wall section name = its exact AutoCAD tag (M1X, M2Y, ...).
      // wallPrefix: 'MURO', // Optional only if you explicitly want MURO_TAG.
      // lintels: 'DINTEL 13x30', // Further geometric variants: _2, _3, ...
      // soleras: 'SOLERA 13x20',
    },
  },
};
