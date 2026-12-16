/**
 * What the seismic analysis chapter adds to its results: the irregularities of E.030 as step 6 evaluates them, the
 * accidental eccentricity of each level as the analysis applied it, and the static analysis worked by hand, from the
 * expressions of the norm, against the program's.
 */
import { evaluateIrregularities } from '@app-alba/building-analysis/irregularity';
import { e030Edition } from '@app-alba/peru-rne';
import { evaluateExpression, facts, heading, procedure, table, type Block, type ProcedureStep } from '@app-alba/calculation-report';
import type { EngineSummary, StructuralAnalysisResult } from '../../../shared/contracts.js';
import { ENGINE_LABELS } from '../../../shared/engines.js';
import { irregularityInput } from '../../project/irregularityInput.js';
import { governingComparison, irregularityCriteria, irregularityVerdict } from '../../project/irregularityCriteria.js';
import { referenceCase } from '../../project/seismicCases.js';
import type { JobRecords, ProjectSettings } from '../../project/ProjectDocument.js';
import { difference, figures, liveStep, type Quantity, type ReportNumbers } from './liveSteps.js';

type Direction = 'x' | 'y';
const DIRECTIONS = ['x', 'y'] as const;
interface SeismicContext extends ReportNumbers { settings: ProjectSettings; jobs: JobRecords }

/**
 * E.030 23 to 25 as the evaluation of step 6 finds them: each criterion, its governing value against its limit and what
 * it concludes; the factors Ia and Ip evaluated and those the analysis took; whether the building is regular and allowed.
 */
export function irregularityBlocks(context: SeismicContext, engine: string | undefined): readonly Block[] {
  const { settings, jobs, format } = context;
  let evaluation: ReturnType<typeof evaluateIrregularities>;
  try { evaluation = evaluateIrregularities(irregularityInput(settings, jobs, engine)); } catch { return []; }
  const references = e030Edition(settings.building.seismicParameters.edition).references, { factors, restriction } = evaluation;
  const number = (value: number) => Number.isFinite(value) ? figures(context, value) : '∞', factor = (value: number) => format.number(value);
  const rows = irregularityCriteria(evaluation).map((criterion) => {
    const { ordinary, extreme } = criterion, governing = governingComparison(criterion);
    const limits = ordinary.governing ? `${ordinary.governing.relation} ${number(ordinary.governing.limit)}${extreme?.governing ? `; extrema ${extreme.governing.relation} ${number(extreme.governing.limit)}` : ''}` : '';
    return [criterion.title, ordinary.group === 'height' ? `En altura (${references.heightIrregularities})` : `En planta (${references.planIrregularities})`, governing ? number(governing.value) : '', limits,
      irregularityVerdict(criterion, factor).text];
  });
  const regularity = factors.regularity === 'regular' ? `Regular (${references.regular})` : factors.regularity === 'irregular' ? `Irregular (${references.irregular})` : 'Por determinar';
  const allowed = restriction?.status === 'pass' ? 'Permitida' : restriction?.status === 'pending' ? 'Pendiente' : 'No permitida';
  return [
    heading(2, 'Verificación de irregularidades'),
    table({ caption: `Irregularidades estructurales, E.030 ${references.heightIrregularities} y ${references.planIrregularities}`, headers: ['Irregularidad', 'Tipo', 'Valor', 'Irregular si', 'Resultado'], rows }),
    facts([[`Ia y Ip evaluados (${references.irregularityFactors})`, `${factor(factors.ia)} y ${factor(factors.ip)}${factors.provisional ? ', provisionales' : ''}`],
      ['Ia e Ip del análisis', `${factor(settings.seismic.irregularityHeightFactor)} y ${factor(settings.seismic.irregularityPlanFactor)}`],
      ['Estructura', regularity], [`Restricciones (${references.irregularityRestrictions})`, allowed]]),
  ];
}

/**
 * E.030 37 as the analysis applied it: at each level and in each direction the plan dimension B across it, the
 * eccentricity e = r·B and the moment Mt = F·e of the level's static force; the top level's worked out, as each repeats it.
 */
export function eccentricityBlocks(context: SeismicContext, result: StructuralAnalysisResult): readonly Block[] {
  const rows = result.accidentalTorsion ?? [];
  if (!rows.length) return [];
  const { format } = context, clause = e030Edition(context.settings.building.seismicParameters.edition).references.accidentalEccentricity;
  const cite = clause ? `E.030 ${clause}` : 'E.030';
  const order = result.levels.map((level) => level.id), sorted = [...rows].sort((a, b) => a.direction.localeCompare(b.direction) || order.indexOf(a.levelId) - order.indexOf(b.levelId));
  const u = (dimension: 'length' | 'force' | 'moment') => ` (${format.unit(dimension)})`;
  const worked = DIRECTIONS.flatMap((direction) => {
    const own = sorted.filter((row) => row.direction === direction).at(-1);
    if (!own) return [];
    const values: Record<string, Quantity> = { r: [own.ratio, undefined], B: [own.dimension, 'length'], e: [own.eccentricity, 'length'], F: [own.force, 'force'] };
    return [procedure(`Nivel ${own.levelId}, sismo en ${direction.toUpperCase()}: ${cite}`, [
      liveStep(context, 'Excentricidad accidental', 'e', '{r} × {B}', values, own.eccentricity, 'length'),
      liveStep(context, 'Momento torsor accidental', 'M_t', '{F} × {e}', values, own.moment, 'moment'),
    ])];
  });
  return [
    heading(2, 'Excentricidad accidental'),
    table({ caption: `Excentricidad accidental por nivel y dirección, Mt = F·e, ${cite}`, headers: ['Nivel', 'Sismo', `B${u('length')}`, 'r', `e${u('length')}`, `F${u('force')}`, `Mt${u('moment')}`],
      rows: sorted.map((row) => [row.levelId, row.direction.toUpperCase(), format.quantity(row.dimension, 'length'), format.percent(row.ratio), format.quantity(row.eccentricity, 'length'),
        format.quantity(row.force, 'force'), format.quantity(row.moment, 'moment')]) }),
    ...worked,
  ];
}

/** What a direction of the static analysis is worked from: its C, R and T, and the program's base shear. */
interface StaticDirection { label: string; directions: readonly Direction[]; C: number; R: number; T: number; V: number }
function staticDirections(result: StructuralAnalysisResult): StaticDirection[] {
  const { seismic } = result;
  if (!seismic.directions) return [{ label: 'X e Y', directions: DIRECTIONS, C: seismic.amplificationFactor, R: seismic.reductionFactor, T: seismic.periodSeconds, V: seismic.baseShearKN }];
  return DIRECTIONS.map((direction) => { const own = seismic.directions![direction];
    return { label: direction.toUpperCase(), directions: [direction], C: own.amplificationFactor, R: own.reductionFactor, T: own.periodSeconds, V: own.baseShearKN }; });
}

/** E.030 35.2: the exponent of the distribution in height, by the period. */
const heightExponent = (period: number) => period <= 0.5 ? 1 : Math.min(0.75 + 0.5 * period, 2);

/** The static shear of a storey as the program found it, in a direction; none where the program kept only another's. */
function programShears(result: StructuralAnalysisResult, direction: Direction): (number | undefined)[] {
  const modal = result.engines.some((engine) => engine.modal);
  return result.levels.map((level) => !result.seismic.directions || direction === 'x' ? level.storyShearKN : modal ? undefined : level.designStoryShearKN?.[direction]);
}
/** The shear of each storey as an engine solved the earthquake of a direction alone: what its walls in that direction take. */
function engineShears(engine: EngineSummary, result: StructuralAnalysisResult, direction: Direction): (number | undefined)[] | undefined {
  const own = referenceCase(engine, direction);
  if (!own || own.modal || !own.converged) return undefined;
  return result.levels.map((level) => { const actions = own.wallActions.filter((action) => action.levelId === level.id && action.direction === direction);
    return actions.length ? actions.reduce((sum, action) => sum + Math.abs(action.shear), 0) : undefined; });
}

/**
 * E.030 34 and 35 worked by hand, as a spreadsheet or Mathcad would: V = Z·U·C·S/R·P, each level's force
 * Fi = Pi·hi^k/ΣPj·hj^k·V and the storey shears; each step a formula with its values, worked again in the .ict. Then
 * its forces and shears against the program's static distribution and against each engine's storey shear, with the
 * difference in percent.
 */
export function staticComparisonBlocks(context: SeismicContext, result: StructuralAnalysisResult): readonly Block[] {
  const { format } = context, { seismic } = result, levels = result.levels;
  if (!levels.length) return [];
  const n = levels.length, u = ` (${format.unit('force')})`, percent = (own: number | undefined, base: number | undefined) => difference(context, own, base);
  const blocks: Block[] = [heading(2, 'Análisis estático por cálculo manual')];
  for (const own of staticDirections(result)) {
    const k = heightExponent(own.T), values: Record<string, number> = { Z: seismic.zoneFactor, U: seismic.useFactor, S: seismic.soilFactor, C: own.C, R: own.R, P: seismic.seismicWeightKN };
    const measure: Record<string, Quantity[1]> = { P: 'force', V: 'force', 'ΣPh': 'moment' };
    levels.forEach((level, i) => { values[`P_${i + 1}`] = level.seismicWeightKN; values[`h_${i + 1}`] = level.elevation; measure[`P_${i + 1}`] = 'force'; measure[`h_${i + 1}`] = 'length'; measure[`F_${i + 1}`] = 'force'; measure[`V_${i + 1}`] = 'force'; });
    const steps: ProcedureStep[] = [];
    // Each step worked out from the values before it, as the sheet works it: what it gives is read by the next.
    const work = (label: string, symbol: string, expression: string) => {
      const result = evaluateExpression(expression, values);
      if (result === undefined) return undefined;
      const quantities = Object.fromEntries([...expression.matchAll(/\{([^}]+)\}/g)].map(([, name]) => [name!, [values[name!]!, measure[name!]] as Quantity]));
      steps.push(liveStep(context, label, symbol, expression, quantities, result, measure[symbol]));
      values[symbol] = result;
      return result;
    };
    work('Fuerza cortante en la base, E.030 34.1', 'V', '{Z} × {U} × {C} × {S} / {R} × {P}');
    // 35.1 with k = 1 (35.2 a) is a sum of products; with another k, the forces are only tabulated.
    const forces: (number | undefined)[] = [], shears: (number | undefined)[] = [];
    if (k === 1) {
      work('Suma de pesos por alturas, E.030 35.1', 'ΣPh', levels.map((_, i) => `{P_${i + 1}} × {h_${i + 1}}`).join(' + '));
      levels.forEach((level, i) => forces.push(work(`Fuerza en el nivel ${level.id}, E.030 35.1`, `F_${i + 1}`, `{P_${i + 1}} × {h_${i + 1}} / {ΣPh} × {V}`)));
      for (let i = n - 1; i >= 0; i--) shears[i] = work(`Cortante del entrepiso ${levels[i]!.id}`, `V_${i + 1}`, i === n - 1 ? `{F_${i + 1}}` : `{F_${i + 1}} + {V_${i + 2}}`);
    }
    blocks.push(facts([['k (E.030 35.2)', `${figures(context, k)}, T = ${format.number(own.T)} s`]]),
      procedure(`Sismo en ${own.label}: E.030 34.1, 35.1 y 35.2`, steps));
    // Against the program: its static distribution, and the shear each engine's walls take of the same earthquake.
    for (const direction of own.directions) {
      const program = programShears(result, direction), engines = result.engines.flatMap((engine) => { const shear = engineShears(engine, result, direction); return shear ? [{ label: ENGINE_LABELS[engine.engine] ?? engine.engine, shear }] : []; });
      const programForce = (i: number) => { const top = program[i], above = i + 1 < n ? program[i + 1] : 0; return top === undefined || above === undefined ? undefined : top - above; };
      const quantity = (value: number | undefined) => value === undefined ? '' : format.quantity(value, 'force');
      blocks.push(table({ caption: `Cálculo manual y programa, sismo en ${direction.toUpperCase()}`,
        headers: ['Nivel', `Fi manual${u}`, `Fi programa${u}`, 'Δ Fi (%)', `Vi manual${u}`, `Vi programa${u}`, 'Δ Vi (%)', ...engines.flatMap((engine) => [`Vi ${engine.label}${u}`, `Δ ${engine.label} (%)`])],
        rows: levels.map((level, i) => [level.id, quantity(forces[i]), quantity(programForce(i)), percent(programForce(i), forces[i]), quantity(shears[i]), quantity(program[i]), percent(program[i], shears[i]),
          ...engines.flatMap((engine) => [quantity(engine.shear[i]), percent(engine.shear[i], shears[i])])]).reverse() }));
    }
  }
  return blocks;
}
