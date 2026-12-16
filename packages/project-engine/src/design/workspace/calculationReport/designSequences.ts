/**
 * The designs of the report as A. San Bartolomé sets them out (Ejemplo de aplicación de la Norma E.070, 9 and 10): the
 * steps of each procedure numbered once, with their formula and what each is; then a table of each storey and direction
 * with a row per step and a column per element; and the element that governs worked out, formula = values with their
 * units = result, against its limit. The values are those the designs kept; nothing here computes them.
 */
import { evaluateExpression, procedure, procedureEquation, spreadsheetFormula, table, type Block, type ExactCell, type HeaderGroup, type TableDatum, type ProcedureCheck, type ProcedureStep } from '@app-alba/calculation-report';

/** How a value of a step is shown: in a unit of the project, in cm or cm² as sections and their steel are, or as a number. */
export type StepUnit = 'force' | 'moment' | 'length' | 'stress' | 'volumetricWeight' | 'area' | 'areaLoad' | 'lineLoad' | 'cm' | 'cm2' | 'MPa' | 'number';

/**
 * A step of a procedure: what it gives (its symbol, as the values are named), its formula as the code writes it, the
 * expression it is worked with where it is worked out (placeholders by symbol, one for each position where they
 * differ) and what it is.
 */
export interface SequenceStep {
  id: string;
  symbol: string;
  unit: StepUnit;
  formula: string;
  meaning: string;
  expression?: string | { edge: string; interior: string };
}

/** How the chapter shows a value, already in the units of the model, and the label of each unit. */
/** How the chapter shows a value, already in the units of the model: as text, as a number in the unit shown, and the label of each unit. */
export interface Shown { value(value: number, unit: StepUnit): string; raw(value: number, unit: StepUnit): number; unit(unit: StepUnit): string }

const WALL: readonly SequenceStep[] = [
  { id: 'Pg', symbol: 'Pg', unit: 'force', formula: 'Pg = PD + 0,25 PL', meaning: 'carga de gravedad acumulada del muro' },
];
const LENGTHS: readonly SequenceStep[] = [
  { id: 'L', symbol: 'L', unit: 'length', formula: 'L', meaning: 'longitud total del muro, incluyendo las columnas de confinamiento' },
  { id: 'Lm', symbol: 'Lm', unit: 'length', formula: 'Lm', meaning: 'longitud del paño mayor o ½ L, lo que sea mayor; en muros de un paño, L' },
  { id: 'Nc', symbol: 'Nc', unit: 'number', formula: 'Nc', meaning: 'número de columnas de confinamiento del muro' },
  { id: 'h', symbol: 'h', unit: 'length', formula: 'h', meaning: 'altura libre del entrepiso' },
];
const GRAVITY: readonly SequenceStep[] = [
  { id: 'Pc', symbol: 'Pc', unit: 'force', formula: 'Pc', meaning: 'carga de gravedad de la mitad de cada paño a los lados de la columna' },
  { id: 'Pt', symbol: 'Pt', unit: 'force', formula: 'Pt', meaning: 'carga tributaria de los muros transversales a la columna (E.070 24.6)' },
];
const BARS: SequenceStep = { id: 'bars', symbol: 'Armado', unit: 'number', formula: 'acero a usar', meaning: 'acero colocado' };
const SECTION_USED: SequenceStep = { id: 'section', symbol: 'Sección (mm)', unit: 'number', formula: 'b × d', meaning: 'sección adoptada' };
const CORE: readonly SequenceStep[] = [
  BARS,
  { id: 'As', symbol: 'As', unit: 'cm2', formula: 'As', meaning: 'área de acero vertical colocada' },
  { id: 'delta', symbol: 'δ', unit: 'number', formula: 'δ', meaning: 'factor de confinamiento: 0,8 sin muros transversales a ambos lados; 1,0 con ellos' },
  { id: 'AnReq', symbol: 'An', unit: 'cm2', formula: 'An = As + (C/φ − As fy) / (0,85 δ f′c), φ = 0,7', meaning: 'área del núcleo de concreto requerida',
    expression: '{As} + ({C} / 0.7 - {As} × {fy}) / (0.85 × {δ} × {fc})' },
];
const SECTION: readonly SequenceStep[] = [
  SECTION_USED,
  { id: 'Ac', symbol: 'Ac', unit: 'cm2', formula: 'Ac', meaning: 'área de concreto de la columna adoptada' },
  { id: 'An', symbol: 'An', unit: 'cm2', formula: 'An', meaning: 'área del núcleo de la columna adoptada' },
  { id: 'AsMin', symbol: 'As', unit: 'cm2', formula: 'As mín = 0,1 f′c Ac / fy, o 4 φ 8 mm', meaning: 'área de acero vertical mínima', expression: '0.1 × {fc} × {Ac} / {fy}' },
];

/** E.070 Table 11, 27.3: a column of a wall that cracks (San Bartolomé 9.2). */
export const CRACKED_COLUMN: readonly SequenceStep[] = [
  ...WALL,
  { id: 'Vm', symbol: 'Vm', unit: 'force', formula: 'Vm', meaning: 'cortante de agrietamiento diagonal (Verificación de corte)' },
  { id: 'Mu', symbol: 'Mu', unit: 'moment', formula: 'Mu', meaning: 'momento flector ante sismo severo (Verificación de corte)' },
  ...LENGTHS,
  { id: 'M', symbol: 'M', unit: 'moment', formula: 'M = Mu − ½ Vm h', meaning: 'momento que toman las columnas', expression: '{Mu} - 0.5 × {Vm} × {h}' },
  { id: 'F', symbol: 'F', unit: 'force', formula: 'F = M / L', meaning: 'fuerza axial producida por M en una columna extrema', expression: '{M} / {L}' },
  ...GRAVITY,
  { id: 'T', symbol: 'T', unit: 'force', formula: 'extrema: T = F − Pc − Pt; interna: T = Vm h / L − Pc − Pt', meaning: 'tracción en la columna',
    expression: { edge: '{F} - {Pc} - {Pt}', interior: '{Vm} × {h} / {L} - {Pc} - {Pt}' } },
  { id: 'C', symbol: 'C', unit: 'force', formula: 'extrema: C = Pc + Pt + F; interna: C = Pc + Pt − ½ Vm h / L', meaning: 'compresión en la columna',
    expression: { edge: '{Pc} + {Pt} + {F}', interior: '{Pc} + {Pt} - 0.5 × {Vm} × {h} / {L}' } },
  { id: 'Vc', symbol: 'Vc', unit: 'force', formula: 'extrema: Vc = 1,5 Vm Lm / (L (Nc + 1)); interna: Vc = Vm Lm / (L (Nc + 1))', meaning: 'cortante en la columna',
    expression: { edge: '1.5 × {Vm} × {Lm} / ({L} × ({Nc} + 1))', interior: '{Vm} × {Lm} / ({L} × ({Nc} + 1))' } },
  { id: 'AsReq', symbol: 'As', unit: 'cm2', formula: 'As = (T + Vc / μ) / (φ fy), φ = 0,85', meaning: 'área de acero vertical requerida por tracción y corte-fricción',
    expression: '({T} + {Vc} / {μ}) / (0.85 × {fy})' },
  ...CORE,
  { id: 'Acf', symbol: 'Acf', unit: 'cm2', formula: 'Acf = Vc / (0,2 f′c φ), φ = 0,85', meaning: 'área de la columna requerida por corte-fricción', expression: '{Vc} / (0.2 × {fc} × 0.85)' },
  { id: 'AcMin', symbol: 'Ac', unit: 'cm2', formula: 'Ac mín = 15 t', meaning: 'área mínima de la columna' },
  ...SECTION,
  { id: 's1', symbol: 's1', unit: 'cm', formula: 's1 = Av fy / (0,3 tn f′c (Ac / An − 1))', meaning: 'espaciamiento de estribos por compresión', expression: '{Av} × {fyt} / (0.3 × {tn} × {fc} × ({Ac} / {An} - 1))' },
  { id: 's2', symbol: 's2', unit: 'cm', formula: 's2 = Av fy / (0,12 tn f′c)', meaning: 'espaciamiento de estribos por compresión', expression: '{Av} × {fyt} / (0.12 × {tn} × {fc})' },
  { id: 's3', symbol: 's3', unit: 'cm', formula: 's3 = ¼ d o 5 cm, lo que sea mayor', meaning: 'espaciamiento de estribos por compresión' },
  { id: 's4', symbol: 's4', unit: 'cm', formula: 's4 = 10 cm', meaning: 'espaciamiento máximo de estribos por compresión' },
  { id: 'zone', symbol: 'zona', unit: 'cm', formula: '45 cm o 1,5 d, lo que sea mayor', meaning: 'zona a confinar en los extremos de la columna' },
  { id: 's', symbol: 's', unit: 'cm', formula: 's', meaning: 'espaciamiento de estribos colocado en la zona confinada' },
];

/** E.070 27.4: a column of a wall that does not crack (San Bartolomé 10.1). */
export const UNCRACKED_COLUMN: readonly SequenceStep[] = [
  ...WALL,
  { id: 'Vu', symbol: 'Vu', unit: 'force', formula: 'Vu', meaning: 'fuerza cortante ante sismo severo (Verificación de corte)' },
  { id: 'Mu', symbol: 'Mu', unit: 'moment', formula: 'Mu', meaning: 'momento flector ante sismo severo (Verificación de corte)' },
  ...LENGTHS,
  { id: 'F', symbol: 'F', unit: 'force', formula: 'F = Mu / L', meaning: 'fuerza axial producida por Mu en una columna extrema', expression: '{Mu} / {L}' },
  ...GRAVITY,
  { id: 'T', symbol: 'T', unit: 'force', formula: 'T = F − Pc − Pt', meaning: 'tracción en la columna extrema', expression: { edge: '{F} - {Pc} - {Pt}', interior: '{F} - {Pc} - {Pt}' } },
  { id: 'C', symbol: 'C', unit: 'force', formula: 'C = Pc + Pt + F', meaning: 'compresión en la columna extrema', expression: { edge: '{Pc} + {Pt} + {F}', interior: '{Pc} + {Pt} + {F}' } },
  { id: 'AsReq', symbol: 'As', unit: 'cm2', formula: 'As = T / (φ fy), φ = 0,9', meaning: 'área de acero vertical requerida por tracción', expression: '{T} / (0.9 × {fy})' },
  ...CORE,
  { id: 'AcMin', symbol: 'Ac', unit: 'cm2', formula: 'Ac mín = 15 t', meaning: 'área mínima de la columna' },
  ...SECTION,
  { id: 's', symbol: 's', unit: 'cm', formula: 's', meaning: 'espaciamiento de estribos colocado en los extremos' },
];

/** E.070 27.3 b), 27.4: the solera of a wall (San Bartolomé 29 to 31 and 20 to 22). */
export const SOLERA = (cracked: boolean): readonly SequenceStep[] => [
  cracked ? { id: 'Vm', symbol: 'Vm', unit: 'force', formula: 'Vm', meaning: 'cortante de agrietamiento diagonal' } : { id: 'Vu', symbol: 'Vu', unit: 'force', formula: 'Vu', meaning: 'fuerza cortante ante sismo severo' },
  LENGTHS[0]!, LENGTHS[1]!,
  { id: 'Ts', symbol: 'Ts', unit: 'force', formula: cracked ? 'Ts = ½ Vm Lm / L' : 'Ts = ½ Vu Lm / L', meaning: 'tracción en la solera', expression: cracked ? '0.5 × {Vm} × {Lm} / {L}' : '0.5 × {Vu} × {Lm} / {L}' },
  { id: 'AsReq', symbol: 'As', unit: 'cm2', formula: 'As = Ts / (φ fy), φ = 0,9', meaning: 'área de acero horizontal requerida', expression: '{Ts} / (0.9 × {fy})' },
  SECTION_USED,
  { id: 'Ac', symbol: 'Ac', unit: 'cm2', formula: 'Ac', meaning: 'área de concreto de la solera' },
  { id: 'AsMin', symbol: 'As', unit: 'cm2', formula: 'As mín = 0,1 f′c Ac / fy, o 4 φ 8 mm', meaning: 'área de acero mínima', expression: '0.1 × {fc} × {Ac} / {fy}' },
  BARS,
  { id: 'As', symbol: 'As', unit: 'cm2', formula: 'As', meaning: 'área de acero longitudinal colocada' },
];

/** E.050 and E.060: the strip footing of a wall, its widths and the pressures on the soil. */
export const FOOTING: readonly SequenceStep[] = [
  { id: 'PD', symbol: 'PD', unit: 'force', formula: 'PD', meaning: 'carga muerta de servicio que llega al cimiento' },
  { id: 'PL', symbol: 'PL', unit: 'force', formula: 'PL', meaning: 'carga viva de servicio que llega al cimiento' },
  { id: 'L', symbol: 'L', unit: 'length', formula: 'L', meaning: 'longitud del muro' },
  { id: 'gamma', symbol: 'γ', unit: 'volumetricWeight', formula: 'γ', meaning: 'peso específico del relleno sobre el cimiento' },
  { id: 'Df', symbol: 'Df', unit: 'length', formula: 'Df', meaning: 'profundidad de cimentación' },
  { id: 'qa', symbol: 'σt', unit: 'stress', formula: 'σt', meaning: 'presión admisible del suelo' },
  { id: 'fill', symbol: 'σr', unit: 'stress', formula: 'σr = γ Df', meaning: 'presión del cimiento y del relleno', expression: '{γ} × {Df}' },
  { id: 'Bg', symbol: 'B', unit: 'length', formula: 'B = (PD + PL) / (L (σt − σr))', meaning: 'ancho que piden las cargas de gravedad', expression: '({PD} + {PL}) / ({L} × ({σt} - {σr}))' },
  { id: 'B', symbol: 'B', unit: 'length', formula: 'B', meaning: 'ancho adoptado, en pasos de 5 cm' },
  { id: 'serviceLoad', symbol: 'P', unit: 'force', formula: 'P = PD + PL + σr B L', meaning: 'carga de servicio sobre el suelo', expression: '{PD} + {PL} + {σr} × {B} × {L}' },
  { id: 'service', symbol: 'σ', unit: 'stress', formula: 'σ = P / (B L) ≤ σt', meaning: 'presión de servicio', expression: '{P} / ({B} × {L})' },
  { id: 'qs', symbol: 'σs', unit: 'stress', formula: 'σs', meaning: 'presión admisible con sismo' },
  { id: 'seismicLoad', symbol: 'Ps', unit: 'force', formula: 'Ps = P ± Ns', meaning: 'carga con el sismo del caso que gobierna' },
  { id: 'seismicArea', symbol: 'Ae', unit: 'area', formula: 'Ae', meaning: 'área efectiva del cimiento con la excentricidad del sismo (E.050 28)' },
  { id: 'seismic', symbol: 'σe', unit: 'stress', formula: 'σe = Ps / Ae ≤ σs', meaning: 'presión con sismo', expression: '{Ps} / {Ae}' },
  { id: 'thickness', symbol: 'hc', unit: 'cm', formula: 'hc', meaning: 'altura del cimiento' },
  { id: 'plinthWidth', symbol: 'bs', unit: 'cm', formula: 'bs', meaning: 'ancho del sobrecimiento' },
  { id: 'plinthHeight', symbol: 'hs', unit: 'cm', formula: 'hs', meaning: 'altura del sobrecimiento' },
];

/**
 * A one-way slab, an aligerado or a solid strip, by E.060: its load per rib or metre, its positive moment by the
 * coefficients of 8.3.4 or by analysis, its steel within the least and the most, its strength and its shear.
 */
export const SLAB_ONE_WAY: readonly SequenceStep[] = [
  { id: 'D', symbol: 'D', unit: 'areaLoad', formula: 'D', meaning: 'carga muerta de servicio por área, con su peso propio' },
  { id: 'L', symbol: 'L', unit: 'areaLoad', formula: 'L', meaning: 'carga viva de servicio por área (E.020)' },
  { id: 'b', symbol: 'b', unit: 'cm', formula: 'b', meaning: 'ancho que carga: el de una vigueta o una franja de 1 m' },
  { id: 'wu', symbol: 'wu', unit: 'lineLoad', formula: 'wu = (1,4 D + 1,7 L) b', meaning: 'carga última (E.060 9.2.1)', expression: '(1.4 × {D} + 1.7 × {L}) × {b}' },
  { id: 'ln', symbol: 'ln', unit: 'length', formula: 'ln', meaning: 'luz libre del paño' },
  { id: 'alpha', symbol: 'α', unit: 'number', formula: 'α', meaning: 'coeficiente del momento positivo (E.060 8.3.4)' },
  { id: 'Mu', symbol: 'Mu', unit: 'moment', formula: 'Mu = wu ln² / α', meaning: 'momento último positivo', expression: '{wu} × {ln}² / {α}' },
  { id: 'MuNeg', symbol: 'Mu⁻', unit: 'moment', formula: 'Mu⁻', meaning: 'momento último negativo mayor de sus apoyos' },
  { id: 'd', symbol: 'd', unit: 'cm', formula: 'd', meaning: 'peralte efectivo' },
  { id: 'AsReq', symbol: 'As', unit: 'cm2', formula: 'As requerida', meaning: 'acero requerido por flexión (E.060 10.2)' },
  { id: 'AsMin', symbol: 'As', unit: 'cm2', formula: 'As mín', meaning: 'acero mínimo (E.060 10.5)' },
  { id: 'AsMax', symbol: 'As', unit: 'cm2', formula: 'As máx', meaning: 'acero máximo (E.060 10.3.4)' },
  { id: 'As', symbol: 'As', unit: 'cm2', formula: 'As', meaning: 'acero colocado' },
  { id: 'a', symbol: 'a', unit: 'cm', formula: 'a = As fy / (0,85 f′c b)', meaning: 'profundidad del bloque de compresión (E.060 10.2.7)', expression: '{As} × {fy} / (0.85 × {fc} × {b})' },
  { id: 'phiMn', symbol: 'φMn', unit: 'moment', formula: 'φMn = 0,9 As fy (d − a/2) ≥ Mu', meaning: 'momento resistente, φ = 0,90 (E.060 9.3.2.1)', expression: '0.9 × {As} × {fy} × ({d} - {a} / 2)' },
  { id: 'AsNegReq', symbol: 'As⁻', unit: 'cm2', formula: 'As⁻ requerida', meaning: 'acero negativo requerido por Mu⁻ en el apoyo (E.060 10.2)' },
  { id: 'AsNegMin', symbol: 'As⁻', unit: 'cm2', formula: 'As⁻ mín', meaning: 'acero negativo mínimo (E.060 10.5)' },
  { id: 'AsNeg', symbol: 'As⁻', unit: 'cm2', formula: 'As⁻', meaning: 'acero negativo colocado' },
  { id: 'phiMnNeg', symbol: 'φMn⁻', unit: 'moment', formula: 'φMn⁻ ≥ Mu⁻', meaning: 'momento resistente negativo, φ = 0,90 (E.060 9.3.2.1)' },
  { id: 'Vu', symbol: 'Vu', unit: 'force', formula: 'Vu', meaning: 'cortante último a la cara del apoyo' },
  { id: 'phiVc', symbol: 'φVc', unit: 'force', formula: 'φVc ≥ Vu', meaning: 'resistencia al corte del concreto, φ = 0,85, 10 % más en viguetas (E.060 11.3.1.1 y 8.11.8)' },
  { id: 'h', symbol: 'h', unit: 'cm', formula: 'h', meaning: 'espesor de la losa' },
  { id: 'hmin', symbol: 'h', unit: 'cm', formula: 'h mín', meaning: 'espesor mínimo sin verificar deflexiones (E.060 9.6.2.1, Tabla 9.1)' },
  { id: 'AsT', symbol: 'Ast', unit: 'cm2', formula: 'Ast', meaning: 'acero de temperatura por metro (E.060 9.7.2)' },
  { id: 'sT', symbol: 's', unit: 'cm', formula: 's', meaning: 'espaciamiento del acero de temperatura (E.060 9.7.3)' },
];
/** A solid slab on two ways by the coefficients of E.060 13.7: its moments per metre in the middle strips, its steel and its shear. */
export const SLAB_TWO_WAY: readonly SequenceStep[] = [
  { id: 'D', symbol: 'D', unit: 'areaLoad', formula: 'D', meaning: 'carga muerta de servicio por área, con su peso propio' },
  { id: 'L', symbol: 'L', unit: 'areaLoad', formula: 'L', meaning: 'carga viva de servicio por área (E.020)' },
  { id: 'wu', symbol: 'wu', unit: 'areaLoad', formula: 'wu = 1,4 D + 1,7 L', meaning: 'carga última por área (E.060 9.2.1)', expression: '1.4 × {D} + 1.7 × {L}' },
  { id: 'A', symbol: 'A', unit: 'length', formula: 'A', meaning: 'luz libre en la dirección corta' },
  { id: 'B', symbol: 'B', unit: 'length', formula: 'B', meaning: 'luz libre en la dirección larga' },
  { id: 'm', symbol: 'm', unit: 'number', formula: 'm = A / B', meaning: 'relación de luces (E.060 13.7)', expression: '{A} / {B}' },
  { id: 'Mu', symbol: 'Ma', unit: 'moment', formula: 'Ma = Ca wu A²', meaning: 'momento positivo por metro en la dirección corta (E.060 13.7.3.2)' },
  { id: 'MuNeg', symbol: 'Ma⁻', unit: 'moment', formula: 'Ma⁻', meaning: 'momento negativo mayor por metro en la dirección corta' },
  { id: 'Mb', symbol: 'Mb', unit: 'moment', formula: 'Mb = Cb wu B²', meaning: 'momento positivo por metro en la dirección larga (E.060 13.7.3.2)' },
  { id: 'MbNeg', symbol: 'Mb⁻', unit: 'moment', formula: 'Mb⁻', meaning: 'momento negativo mayor por metro en la dirección larga' },
  { id: 'd', symbol: 'd', unit: 'cm', formula: 'd', meaning: 'peralte efectivo' },
  { id: 'AsReq', symbol: 'As', unit: 'cm2', formula: 'As requerida', meaning: 'acero requerido por metro en la dirección corta (E.060 10.2)' },
  { id: 'AsMin', symbol: 'As', unit: 'cm2', formula: 'As mín', meaning: 'acero mínimo por metro (E.060 9.7)' },
  { id: 'As', symbol: 'As', unit: 'cm2', formula: 'As', meaning: 'acero colocado por metro en la dirección corta' },
  { id: 'b', symbol: 'b', unit: 'cm', formula: 'b', meaning: 'franja de diseño' },
  { id: 'a', symbol: 'a', unit: 'cm', formula: 'a = As fy / (0,85 f′c b)', meaning: 'profundidad del bloque de compresión (E.060 10.2.7)', expression: '{As} × {fy} / (0.85 × {fc} × {b})' },
  { id: 'phiMn', symbol: 'φMn', unit: 'moment', formula: 'φMn = 0,9 As fy (d − a/2) ≥ Ma', meaning: 'momento resistente por metro en la dirección corta, φ = 0,90 (E.060 9.3.2.1)', expression: '0.9 × {As} × {fy} × ({d} - {a} / 2)' },
  { id: 'AsB', symbol: 'Asb', unit: 'cm2', formula: 'Asb', meaning: 'acero colocado por metro en la dirección larga' },
  { id: 'phiMnB', symbol: 'φMnb', unit: 'moment', formula: 'φMnb ≥ Mb', meaning: 'momento resistente por metro en la dirección larga' },
  { id: 'Vu', symbol: 'Vu', unit: 'force', formula: 'Vu', meaning: 'cortante último por metro (E.060 13.7.4)' },
  { id: 'phiVc', symbol: 'φVc', unit: 'force', formula: 'φVc ≥ Vu', meaning: 'resistencia al corte del concreto por metro, φ = 0,85 (E.060 11.3.1.1)' },
  { id: 'h', symbol: 'h', unit: 'cm', formula: 'h', meaning: 'espesor de la losa' },
  { id: 'hmin', symbol: 'h', unit: 'cm', formula: 'h mín', meaning: 'espesor mínimo (E.060 9.6.3.3)' },
];

/**
 * A procedure worked again by hand from its own expressions, step by step as the .ict works it: each step with an
 * expression from the values before it, the others as the design kept them. By the id of each step, in the model's units.
 */
export function workedByHand(steps: readonly SequenceStep[], values: Readonly<Record<string, number | undefined>>, position: 'edge' | 'interior'): Record<string, number> {
  const named: Record<string, number> = {}, worked: Record<string, number> = {};
  // The materials, as every worked example reads them.
  for (const id of ['fc', 'fy', 'fyt'] as const) if (values[id] !== undefined) named[id] = values[id]!;
  for (const step of steps) {
    const source = typeof step.expression === 'object' ? step.expression[position] : step.expression;
    const value = source ? evaluateExpression(source, named) : values[step.id];
    if (value === undefined) continue;
    if (source) worked[step.id] = value;
    named[step.symbol] = value;
  }
  return worked;
}

/** The steps of a procedure numbered once, each with its formula and what it is. */
export const sequenceTable = (caption: string, steps: readonly SequenceStep[]): Block =>
  table({ caption, headers: ['N°', 'Fórmula', 'Descripción'], rows: steps.map((step, n) => [`${n + 1})`, step.formula, step.meaning]) });

/**
 * A column of a table by element: what it is under the name of its group, its values by step, already in the model's
 * units, and which of the expressions of a step it is worked with (an extreme column, an interior one).
 */
export interface ElementColumn { group: string; label: string; values: Readonly<Record<string, number | string | undefined>>; position?: 'edge' | 'interior' }

/** The data the expressions read besides the steps, by the symbol they read it with: the id it is kept under and its unit. */
const DATA: Readonly<Record<string, { id: string; unit: StepUnit; label: string }>> = {
  fc: { id: 'fc', unit: 'MPa', label: 'f′c' }, fy: { id: 'fy', unit: 'MPa', label: 'fy' }, fyt: { id: 'fyt', unit: 'MPa', label: 'fyt' },
  μ: { id: 'mu', unit: 'number', label: 'μ' }, tn: { id: 'tn', unit: 'cm', label: 'tn' }, Av: { id: 'Av', unit: 'cm2', label: 'Av' },
};
/** A number as a formula writes it: fifteen figures at most, its exponent as Excel reads it. */
const literal = (value: number) => String(Number(value.toPrecision(15))).replace('e', 'E');

/**
 * Each number of a table by element unrounded, in the unit it is shown in, for a spreadsheet; where the step is worked
 * from the steps above it in the same column, the formula, each value read from its cell turned back to the units of
 * the model, the data the column keeps besides (f′c, fy) read from a row of their own, named in `used`, and the result
 * turned to its unit. A formula goes only if it gives the value the design kept.
 */
function exactCells(steps: readonly SequenceStep[], column: ElementColumn, shown: Shown, used: Set<string>): (ExactCell | null)[] {
  const factor = (unit: StepUnit) => shown.raw(1, unit);
  return steps.map((step, row) => {
    const value = column.values[step.id];
    if (typeof value !== 'number') return null;
    const own: ExactCell = { value: shown.raw(value, step.unit) };
    const source = typeof step.expression === 'object' ? step.expression[column.position ?? 'edge'] : step.expression;
    if (!source) return own;
    const model: Record<string, number> = {};
    const ref = (name: string): string | undefined => {
      // The nearest step above with that symbol, as the procedure reads it: the value it last gave that name.
      for (let k = row - 1; k >= 0; k--) {
        const above = steps[k]!, kept = column.values[above.id];
        if (above.symbol !== name || typeof kept !== 'number') continue;
        model[name] = kept;
        const scale = factor(above.unit);
        return scale === 1 ? `{r:${k}}` : `{r:${k}}/${literal(scale)}`;
      }
      const datum = DATA[name], kept = datum ? column.values[datum.id] : undefined;
      if (!datum || typeof kept !== 'number') return undefined;
      model[name] = kept; used.add(name);
      const scale = factor(datum.unit);
      return scale === 1 ? `{d:${name}}` : `{d:${name}}/${literal(scale)}`;
    };
    const formula = spreadsheetFormula(source, ref), worked = formula ? evaluateExpression(source, model) : undefined;
    if (formula === undefined || worked === undefined || Math.abs(worked - value) > 1e-6 * Math.max(1, Math.abs(value))) return own;
    const scale = factor(step.unit);
    return { ...own, formula: scale === 1 ? formula : `${literal(scale)}*(${formula})` };
  });
}

/** As many element columns a table takes across the page. */
const ACROSS = 7;
/**
 * The numbers of a row of a table by element, a column per step (`columns`, the id of the step of each), unrounded in
 * the unit shown; where a step is worked, its formula: each value read from its cell in the row, a datum of the whole
 * table (`data`, by id, in rows of their own over it) from its cell, and a step neither shows worked in place from its
 * own expression; the result turned to its unit. A formula goes only if it gives the value the design kept.
 */
export function rowExactCells(steps: readonly SequenceStep[], values: Readonly<Record<string, number | undefined>>, columns: readonly (string | undefined)[],
  data: Readonly<Record<string, number>>, shown: Shown): (ExactCell | null)[] {
  const factor = (unit: StepUnit) => shown.raw(1, unit);
  // The step a symbol reads: one a column shows, the one named as its symbol first (B, the width adopted, before B grav.).
  const stepOf = (name: string) => {
    const all = steps.filter((step) => step.symbol === name), here = all.filter((step) => columns.includes(step.id));
    return [...here.filter((step) => step.id === name), ...here, ...all.filter((step) => step.id in data), ...all][0];
  };
  const worked = (source: string, depth: number): { text: string; model: number } | undefined => {
    const model: Record<string, number> = {};
    const ref = (name: string): string | undefined => {
      const step = stepOf(name);
      if (!step) return undefined;
      const scale = factor(step.unit), column = columns.indexOf(step.id), value = values[step.id];
      const scaled = (cell: string) => scale === 1 ? cell : `${cell}/${literal(scale)}`;
      if (column >= 0 && typeof value === 'number') { model[name] = value; return scaled(`{c:${column}}`); }
      if (step.id in data) { model[name] = data[step.id]!; return scaled(`{D:${step.id}}`); }
      const inner = typeof step.expression === 'string' && depth < 4 ? worked(step.expression, depth + 1) : undefined;
      if (!inner) return undefined;
      model[name] = inner.model;
      return `(${inner.text})`;
    };
    const text = spreadsheetFormula(source, ref), value = text === undefined ? undefined : evaluateExpression(source, model);
    return text === undefined || value === undefined ? undefined : { text, model: value };
  };
  return columns.map((id) => {
    const step = id ? steps.find((item) => item.id === id) : undefined, value = id ? values[id] : undefined;
    if (!step || typeof value !== 'number' || !Number.isFinite(value)) return null;
    const own: ExactCell = { value: shown.raw(value, step.unit) };
    const result = typeof step.expression === 'string' ? worked(step.expression, 0) : undefined;
    if (!result || Math.abs(result.model - value) > 1e-6 * Math.max(1, Math.abs(value))) return own;
    const scale = factor(step.unit);
    return { ...own, formula: scale === 1 ? result.text : `${literal(scale)}*(${result.text})` };
  });
}

/**
 * A row per step and a column per element, the elements of each group under its name; split into as many tables as
 * the page asks, never a group across two of them.
 */
export function transposedTables(caption: string, steps: readonly SequenceStep[], columns: readonly ElementColumn[], shown: Shown): Block[] {
  const chunks: ElementColumn[][] = [];
  for (const group of [...new Set(columns.map((column) => column.group))]) {
    const own = columns.filter((column) => column.group === group), last = chunks.at(-1);
    if (last && last.length + own.length <= ACROSS) last.push(...own); else chunks.push([...own]);
  }
  const cell = (value: number | string | undefined, step: SequenceStep) => value === undefined ? '' : typeof value === 'string' ? value : shown.value(value, step.unit);
  return chunks.map((chunk, n) => {
    const groups: HeaderGroup[] = [{ title: '', span: 1 }];
    for (const column of chunk) { const last = groups.at(-1)!; if (groups.length > 1 && last.title === column.group) last.span += 1; else groups.push({ title: column.group, span: 1 }); }
    const unit = (step: SequenceStep) => shown.unit(step.unit) ? ` (${shown.unit(step.unit)})` : '';
    const present = steps.filter((step) => chunk.some((column) => column.values[step.id] !== undefined));
    const used = new Set<string>(), exact = chunk.map((column) => exactCells(present, column, shown, used));
    // The data the formulas read, a row each, in the unit the report gives it.
    const data: TableDatum[] = [...used].map((name) => { const datum = DATA[name]!, unit = shown.unit(datum.unit);
      return { name, label: `${datum.label}${unit ? ` (${unit})` : ''}`, values: [null, ...chunk.map((column) => { const kept = column.values[datum.id]; return typeof kept === 'number' ? shown.raw(kept, datum.unit) : null; })] }; });
    return table({ caption: chunks.length > 1 ? `${caption} (${n + 1} de ${chunks.length})` : caption, headers: ['Paso', ...chunk.map((column) => column.label)], groups,
      rows: present.map((step) => [`${steps.indexOf(step) + 1}) ${step.symbol}${unit(step)}`, ...chunk.map((column) => cell(column.values[step.id], step))]),
      exact: present.map((_, row) => [null, ...exact.map((cells) => cells[row] ?? null)]), data });
  });
}

/**
 * The element that governs worked out: its data, then each step that is worked, formula = values with their units =
 * result; closed by its checks.
 */
export function workedExample(reference: string, steps: readonly SequenceStep[], values: Readonly<Record<string, number | undefined>>, shown: Shown,
  position: 'edge' | 'interior', checks: readonly ProcedureCheck[]): Block {
  const withUnit = (step: SequenceStep, value: number) => { const unit = shown.unit(step.unit); return `${shown.value(value, step.unit)}${unit ? ` ${unit}` : ''}`; };
  // Each value by its symbol, as the expressions name it, with its unit. Where a required and a placed value share a
  // symbol (As, An, Ac, B), the expressions read the placed one: the step named as its symbol.
  const data: readonly SequenceStep[] = [
    { id: 'fc', symbol: 'fc', unit: 'MPa', formula: '', meaning: '' }, { id: 'fy', symbol: 'fy', unit: 'MPa', formula: '', meaning: '' },
    { id: 'fyt', symbol: 'fyt', unit: 'MPa', formula: '', meaning: '' }, { id: 'mu', symbol: 'μ', unit: 'number', formula: '', meaning: '' },
    { id: 'tn', symbol: 'tn', unit: 'cm', formula: '', meaning: '' }, { id: 'Av', symbol: 'Av', unit: 'cm2', formula: '', meaning: '' },
  ];
  const named: Record<string, string> = {}, live: Record<string, { value: number; unit: string }> = {};
  const name = (step: SequenceStep) => { const value = values[step.id]; if (value !== undefined) { named[step.symbol] = withUnit(step, value); live[step.symbol] = { value: shown.raw(value, step.unit), unit: shown.unit(step.unit) }; } };
  const all = [...data, ...steps];
  all.filter((step) => step.id !== step.symbol).forEach(name);
  all.filter((step) => step.id === step.symbol).forEach(name);
  const worked: ProcedureStep[] = steps.flatMap((step, n) => {
    const value = values[step.id], source = typeof step.expression === 'object' ? step.expression[position] : step.expression;
    if (value === undefined || !source) return [];
    const unit = shown.unit(step.unit), result = shown.value(value, step.unit);
    const equation = procedureEquation({ expression: source, values: named, result: { symbol: step.symbol, value: result, unit } });
    // Worked again by another program, a required value is named apart from the placed one it shares its symbol with.
    const shared = step.id !== step.symbol && steps.some((other) => other.id === step.symbol);
    const symbol = shared ? `${step.symbol}.${step.id.slice(step.symbol.length).toLowerCase() || 'req'}` : step.symbol;
    return [{ label: `${n + 1}) ${step.meaning[0]!.toUpperCase()}${step.meaning.slice(1)}`, ...(equation ? { equation } : {}), symbolic: `${step.symbol} = ${source.replace(/[{}]/g, '')}`, numeric: '', result: `${result}${unit ? ` ${unit}` : ''}`,
      live: { expression: source, values: live, result: { symbol, value: shown.raw(value, step.unit), unit } } }];
  });
  return procedure(reference, worked, checks);
}
