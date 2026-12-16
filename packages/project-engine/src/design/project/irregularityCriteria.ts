import type { IrregularityEvaluation } from '@app-alba/building-analysis/irregularity';
import type { IrregularityCheck, IrregularityId } from '@app-alba/peru-rne';

export type IrregularityStage = 'pre' | 'post';
/** A criterion of the norm: the ordinary irregularity and, when the table has one, its extreme form, shown together. */
export interface IrregularityCriterion { title: string; stage: IrregularityStage; ordinary: IrregularityCheck; extreme?: IrregularityCheck }
export const IRREGULARITY_CRITERIA: readonly { title: string; stage: IrregularityStage; ordinary: IrregularityId; extreme?: IrregularityId }[] = [
  { title: 'Masa o peso', stage: 'pre', ordinary: 'mass' },
  { title: 'Geometría vertical', stage: 'pre', ordinary: 'verticalGeometry' },
  { title: 'Discontinuidad de los sistemas resistentes', stage: 'pre', ordinary: 'discontinuity', extreme: 'extremeDiscontinuity' },
  { title: 'Esquinas entrantes', stage: 'pre', ordinary: 'reentrantCorner' },
  { title: 'Discontinuidad del diafragma', stage: 'pre', ordinary: 'diaphragmDiscontinuity' },
  { title: 'Sistemas no paralelos', stage: 'pre', ordinary: 'nonParallel' },
  { title: 'Rigidez (piso blando)', stage: 'post', ordinary: 'softStory', extreme: 'extremeSoftStory' },
  { title: 'Resistencia (piso débil)', stage: 'post', ordinary: 'weakStory', extreme: 'extremeWeakStory' },
  { title: 'Torsión', stage: 'post', ordinary: 'torsion', extreme: 'extremeTorsion' },
];

/** The criteria of an evaluation, each with its ordinary and extreme checks. */
export function irregularityCriteria(evaluation: IrregularityEvaluation): IrregularityCriterion[] {
  return IRREGULARITY_CRITERIA.map((item) => ({ title: item.title, stage: item.stage, ordinary: evaluation.checks.find((check) => check.id === item.ordinary)!,
    ...(item.extreme ? { extreme: evaluation.checks.find((check) => check.id === item.extreme)! } : {}) }));
}

export type IrregularityTone = 'regular' | 'irregular' | 'extreme' | 'pending' | 'none';
/** What the criterion concludes, in words: the extreme form wins over the ordinary one. */
export function irregularityVerdict({ ordinary, extreme }: IrregularityCriterion, factor: (value: number) => string = (value) => value.toFixed(2)): { text: string; tone: IrregularityTone } {
  const name = ordinary.group === 'height' ? 'Ia' : 'Ip';
  if (extreme?.status === 'irregular') return { text: `Irregular extrema, ${name} = ${factor(extreme.factor)}`, tone: 'extreme' };
  if (ordinary.status === 'irregular') return { text: `Irregular, ${name} = ${factor(ordinary.factor)}`, tone: 'irregular' };
  const pending = [ordinary, extreme].find((item) => item?.status === 'pending');
  if (pending) return { text: `Pendiente (${pending.requires.join(' ').match(/paso \d+/)?.[0] ?? 'análisis sísmico'})`, tone: 'pending' };
  if (ordinary.status === 'notApplicable' && (!extreme || extreme.status === 'notApplicable')) return { text: 'No aplica', tone: 'none' };
  return { text: 'Regular', tone: 'regular' };
}

/** The comparison that decides a criterion: the extreme one where it is irregular, the ordinary one otherwise. */
export const governingComparison = ({ ordinary, extreme }: IrregularityCriterion) => (extreme?.status === 'irregular' ? extreme : ordinary).governing;
