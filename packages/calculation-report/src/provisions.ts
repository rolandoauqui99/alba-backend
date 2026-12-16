/**
 * The provisions the report quotes. E.070:2006 as published (the verified text of tmp/masonry-design/e070.txt, its
 * layout undone); E.030 only by the article of the project's edition the calculations cite and the expression they
 * apply, as the engineer chose.
 */
import { e030Edition, type E030EditionId } from '@app-alba/peru-rne';
import type { FormulaId } from './model.js';

/** A provision of a code, as it is published: its clause, title, text, and the formula it gives, by name, after the paragraph that introduces it (the first, unless said). */
export interface Provision { code: string; clause: string; title: string; text: readonly string[]; formula?: FormulaId; formulaAfter?: number }

/** Cited without its year: the year of each code is said once, among the codes the report applies. */
const E070 = 'RNE E.070';

export const PROVISIONS = {
  thickness: {
    code: E070, clause: '19.1 a)', title: 'Espesor efectivo',
    text: ['El espesor efectivo (ver 2.1.13) mínimo será: t ≥ h/20 para las Zonas Sísmicas 2 y 3; t ≥ h/25 para la Zona Sísmica 1.',
      'Donde “h” es la altura libre entre los elementos de arriostre horizontales o la altura efectiva de pandeo (ver Artículo 3 (3.6)).'],
    formula: 'thickness',
  },
  axial: {
    code: E070, clause: '19.1 b)', title: 'Esfuerzo axial máximo',
    text: ['El esfuerzo axial máximo (σm) producido por la carga de gravedad máxima de servicio (Pm), incluyendo el 100% de sobrecarga, será inferior a:',
      'Donde “L” es la longitud total del muro (incluyendo el peralte de las columnas para el caso de los muros confinados).'],
    formula: 'axial',
  },
  density: {
    code: E070, clause: '19.2 b)', title: 'Densidad mínima de muros reforzados',
    text: ['La densidad mínima de muros portantes (ver Artículo 17) a reforzar en cada dirección del edificio se obtendrá mediante la siguiente expresión:',
      'Donde: “Z”, “U” y “S” corresponden a los factores de zona sísmica, importancia y de suelo, respectivamente, especificados en la NTE E.030 Diseño Sismorresistente. “N” es el número de pisos del edificio; “L” es la longitud total del muro (incluyendo columnas, sí existiesen); y, “t” es el espesor efectivo del muro.',
      'De no cumplirse la expresión (Artículo 19 (19.2b)), podrá cambiarse el espesor de algunos de los muros, o agregarse placas de concreto armado, en cuyo caso, para hacer uso de la fórmula, deberá amplificarse el espesor real de la placa por la relación Ec/Em, donde Ec y Em son los módulos de elasticidad del concreto y de la albañilería, respectivamente.'],
    formula: 'density',
  },
  cracking: {
    code: E070, clause: '26.2', title: 'Control de fisuración',
    text: ['Para todos los muros de albañilería deberá verificarse que en cada entrepiso se satisfaga la siguiente expresión que controla la ocurrencia de fisuras por corte:',
      'donde: “Ve” es la fuerza cortante producida por el “sismo moderado” en el muro en análisis y “Vm” es la fuerza cortante asociada al agrietamiento diagonal de la albañilería (ver Artículo 26 (26.3)).'],
    formula: 'cracking',
  },
  diagonal: {
    code: E070, clause: '26.3', title: 'Resistencia al agrietamiento diagonal',
    text: ['La resistencia al corte (Vm) de los muros de albañilería se calculará en cada entrepiso mediante las siguientes expresiones: unidades de arcilla y de concreto, Vm = 0,5 v´m α t L + 0,23 Pg; unidades sílico-calcáreas, Vm = 0,35 v´m α t L + 0,23 Pg.',
      'donde: v´m = resistencia característica a corte de la albañilería (ver Artículo 13 (13.8 y 13.9)); Pg = carga gravitacional de servicio, con sobrecarga reducida (NTE E.030 Diseño Sismorresistente); t = espesor efectivo del muro (ver Artículo 3 (3.13)); L = longitud total del muro (incluyendo a las columnas en el caso de muros confinados); α = factor de reducción de resistencia al corte por efectos de esbeltez, calculado como:',
      'donde: “Ve” es la fuerza cortante del muro obtenida del análisis elástico; y, “Me” es el momento flector del muro obtenido del análisis elástico.'],
    formula: 'diagonal', formulaAfter: 2,
  },
  building: {
    code: E070, clause: '26.4', title: 'Verificación de la resistencia al corte del edificio',
    text: ['Con el objeto de proporcionar una adecuada resistencia y rigidez al edificio, en cada entrepiso “i” y en cada dirección principal del edificio, se deberá cumplir que la resistencia al corte sea mayor que la fuerza cortante producida por el sismo severo, es decir que:',
      'La sumatoria de resistencias al corte (ΣVmi) incluirá sólo el aporte de los muros reforzados (confinados o armados) y el aporte de los muros de concreto armado, sin considerar en este caso la contribución del refuerzo horizontal.',
      'Cuando ΣVmi en cada entrepiso sea mayor o igual a 3 VEi, se considerará que el edificio se comporta elásticamente.'],
    formula: 'building',
  },
  severe: {
    code: E070, clause: '27 c)', title: 'Fuerzas internas del sismo severo',
    text: ['Las fuerzas internas para el diseño de los muros en cada entrepiso “i” serán las del “sismo severo” (Vui, Mui), y se obtendrán amplificando los valores obtenidos del análisis elástico ante el “sismo moderado” (Vei, Mei) por la relación cortante de agrietamiento diagonal (Vm1) entre cortante producido por el “sismo moderado” (Ve1), ambos en el primer piso. El factor de amplificación no deberá ser menor que dos ni mayor que tres: 2 ≤ Vm1/Ve1 ≤ 3.'],
    formula: 'severe',
  },
  upper: {
    code: E070, clause: '27.2 a)', title: 'Agrietamiento diagonal en los entrepisos superiores',
    text: ['En cada entrepiso superior al primero (i > 1), deberá verificarse para cada muro confinado que: Vmi > Vui. De no cumplirse esta condición, el entrepiso “i” también se agrietará y sus confinamientos deberán ser diseñados para soportar “Vmi”, en forma similar al primer entrepiso.'],
  },
  columns: {
    code: E070, clause: '27.3 a)', title: 'Diseño de las columnas de confinamiento',
    text: ['Las fuerzas internas en las columnas se obtendrán aplicando las expresiones de la Tabla 11.',
      'El área de la sección de las columnas será la mayor de las que proporcione el diseño por compresión o el diseño por corte fricción, pero no menor que 15 veces el espesor de la columna (15 t) en cm².'],
  },
  common: {
    code: E070, clause: '26.1 a)', title: 'Muros que se interceptan',
    text: ['Cuando se presenten muros que se intercepten perpendicularmente, se tomará como elemento de refuerzo vertical común a ambos muros (sección transversal de columnas, refuerzos verticales, etc.) en el punto de intersección, al mayor elemento de refuerzo proveniente del diseño independiente de ambos muros.'],
  },
  outOfPlane: {
    code: E070, clause: '29.6 y 29.7', title: 'Carga sísmica perpendicular al plano del muro',
    text: ['El paño de albañilería se supondrá que actúa como una losa simplemente apoyada en sus arriostres, sujeta a cargas sísmicas uniformemente distribuidas. La magnitud de esta carga (w, en kg/m2) para un metro cuadrado de muro se calculará mediante la siguiente expresión: w = 0,8 Z U C1 γ e.',
      'Donde: Z = factor de zona, U = factor de importancia y C1 = coeficiente sísmico, especificados en la NTE E.030 Diseño Sismorresistente; e = espesor bruto del muro (incluyendo tarrajeos), en metros; γ = peso volumétrico de la albañilería.',
      'El momento flector distribuido por unidad de longitud (Ms, en kg-m/m), producido por la carga sísmica “w”, se calculará mediante la siguiente fórmula: Ms = m w a², donde m = coeficiente de momento (adimensional) indicado en la Tabla 12 y a = dimensión crítica del paño de albañilería (ver la Tabla 12), en metros.'],
  },
  bracing: {
    code: E070, clause: '18.2 y 29.10', title: 'Diseño de los arriostres',
    text: ['Los arriostres se diseñarán como apoyos del muro arriostrado, considerando a éste como si fuese una losa sujeta a fuerzas perpendiculares a su plano (Capítulo 10).',
      'Para el análisis y diseño de los elementos de arriostres se emplearán métodos racionales y la armadura que se obtenga por este concepto, no se sumará al refuerzo evaluado ante acciones sísmicas coplanares, sino que se adoptará el mayor valor respectivo.'],
  },
  nonBearingTension: {
    code: E070, clause: '31.3', title: 'Muros no portantes: tracción por flexión',
    text: ['En la albañilería simple el esfuerzo normal producido por el momento flector “Ms”, se obtendrá como: fm = 6 Ms / t² y no será mayor que f′t = 0,147 MPa (1,5 kg/cm2).'],
  },
} as const satisfies Readonly<Record<string, Provision>>;

/** The E.030 provisions the report cites, by the articles of the project's edition. */
export function e030Provisions(edition: E030EditionId) {
  const { references } = e030Edition(edition), code = 'RNE E.030';
  return {
    system: { code, clause: references.systemsClause, title: 'Sistema estructural y coeficiente básico de reducción', text: [] },
    weight: { code, clause: references.seismicWeight, title: 'Peso sísmico', text: [], formula: 'weight' },
    period: { code, clause: references.period, title: 'Período fundamental', text: [], formula: 'period' },
    baseShear: { code, clause: '', title: 'Fuerza cortante en la base', text: [], formula: 'base-shear' },
    timeHistory: { code, clause: references.timeHistory, title: 'Análisis tiempo-historia', text: [] },
    drift: { code, clause: `${references.displacements} y ${references.drift}`, title: 'Desplazamientos laterales y distorsión de entrepiso', text: [],
      formula: 'drift' },
  } as const satisfies Readonly<Record<string, Provision>>;
}
