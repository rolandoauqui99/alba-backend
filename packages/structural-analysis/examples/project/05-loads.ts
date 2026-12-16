import { units } from '@app-alba/engineering-units';
import type { ProjectAnalysisOptions } from '../../dist/index.js';
import { fm } from './04-materials.ts';
export const metering: ProjectAnalysisOptions['metering'] = {
  liveLoadPerArea: units.convert(0.20, 'tf/m2', 'kPa'),
  seismicLiveLoadFactor: 0.25,
  // Ultimo nivel = techo/azotea. Configura su carga y participacion de forma independiente.
  roof: {
    liveLoadPerArea: units.convert(0.10, 'tf/m2', 'kPa'),
    seismicLiveLoadFactor: 0.25,
    // Peso permanente completo en ambos metrados; cada longitud pertenece al muro indicado.
    parapets: [
      // { name: 'Parapeto fachada', wallTag: 'M1X', length: 3, height: 1, thickness: 0.13 },
    ],
  },
  axial: {
    enabled: true,
    // Ingresa f'm en tf/m². Cero deja la comprobacion pendiente; nunca indica que cumple.
    fm: units.convert(fm, 'tf/m2', 'kPa'),
    // Acabados propios de azotea, sin heredar las partidas de entrepisos.
    roofAreaWeights: [],
  },
  includePlaster: true,
  includeBondBeams: true,
  // Partidas permanentes de nombre libre. Valores en kN/m²; areas en m².
  // Cada partida une sus superficies: los solapes se cuentan una sola vez.
  // Partidas distintas representan capas distintas y pueden usar la misma superficie.
  areaWeights: [
    // {
    {
      name:"cielo-raso",
      surfaces : ["internal-tributary"],
      weightPerArea: units.convert(0.010, "tf/m2", "kPa")
    },
    {
      name: "acabados",
      surfaces: ["internal-tributary", "lintel-plan", "solera-plan"],
      weightPerArea: units.convert(0.10, "tf/m2", "kPa")
    }
    //   name: 'Acabado de piso',
    //   weightPerArea: units.convert(0.10, 'tf/m2', 'kPa'),
    //   surfaces: ['internal-tributary', 'solera-plan', 'lintel-plan'],
    //   targets: { categories: ['wall-x', 'wall-y'], tags: ['M1X', 'M1Y'] },
    //   // tags limita a muros; incluye sus mitades de dintel y areas tributarias.
    //   // levels: ['Nivel 1'], // Omitir aplica en todos los niveles.
    //   // additionalAreas: [{ tag: 'M1X', area: 1.2 }],
    //   // Area desarrollada neta (caras inferiores/laterales), NO una proyeccion.
    //   // Centroide opcional {x,y} en coordenadas originales CAD (m).
    //   // Si se omite, se usa el centroide fisico del elemento indicado.
    // },
  ],
};

/** Linear elastic response to moderate earthquake forces; do not divide by two again. */
export const seismic: ProjectAnalysisOptions['seismic'] = {
  edition: "2026", // Edición de la E.030 con la que se diseña.
  level: "moderate",
  zoneFactor: 0.45,
  useFactor: 1,
  soilFactor: 1.20,
  amplificationFactor: 2.5,
  reductionFactor: 6,
  irregularityHeightFactor: 1, // Ia: factor adoptado de irregularidad en altura.
  irregularityPlanFactor: 1, // Ip: factor adoptado de irregularidad en planta. R aplicado = 6 * Ia * Ip.
  // periodSeconds: 0.20, // Otherwise T = total height / 60 (masonry walls).
  caseNames: { x: 'SX', y: 'SY' },
  torsion: {
    rigidity: { endCondition: "cantilever" }, // Usa wallHeight de cada nivel (03-geometry), sin losa. Alternativa: 'fixed-fixed'.
    accidental: { enabled: false, ratio: 0.05 },
    // Physical plan envelope is read from selected slabs. Override per level, in metres:
    // dimensions: { 'Nivel 1': { x: 8.0, y: 6.0 } },
    // In automatic mode ETABS uses its internal CM and diaphragm widths; these dimensions are for APP-ALBA reports only.
  },
};
