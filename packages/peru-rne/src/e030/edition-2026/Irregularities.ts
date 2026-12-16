/**
 * Structural irregularities of RNE E.030:2026, articles 23 to 25 and Tables 11 and 12: each criterion as published,
 * with what it compares, its limit and its factor. Numbers in, checks out: no geometry, no analysis engine.
 */
export type HeightIrregularity = 'softStory' | 'weakStory' | 'extremeSoftStory' | 'extremeWeakStory' | 'mass' | 'verticalGeometry' | 'discontinuity' | 'extremeDiscontinuity';
export type PlanIrregularity = 'torsion' | 'extremeTorsion' | 'reentrantCorner' | 'diaphragmDiscontinuity' | 'nonParallel';
export type IrregularityId = HeightIrregularity | PlanIrregularity;
export type IrregularityGroup = 'height' | 'plan';
/** Pending: it needs data not available yet; not applicable: the norm's own condition for it is not met. */
export type IrregularityStatus = 'regular' | 'irregular' | 'pending' | 'notApplicable';
/** Before the analysis, from the configuration; after it, from its results. */
export type IrregularityStage = 'preAnalysis' | 'postAnalysis';
export type IrregularityDirection = 'x' | 'y';

/** Table 11 (Ia) and Table 12 (Ip). */
export const HEIGHT_IRREGULARITY_FACTORS: Readonly<Record<HeightIrregularity, number>> = {
  softStory: 0.75, weakStory: 0.75, extremeSoftStory: 0.5, extremeWeakStory: 0.5,
  mass: 0.9, verticalGeometry: 0.9, discontinuity: 0.8, extremeDiscontinuity: 0.6,
};
export const PLAN_IRREGULARITY_FACTORS: Readonly<Record<PlanIrregularity, number>> = {
  torsion: 0.75, extremeTorsion: 0.6, reentrantCorner: 0.9, diaphragmDiscontinuity: 0.85, nonParallel: 0.9,
};
/** The extreme irregularities, those Table 13 restricts. */
export const EXTREME_IRREGULARITIES: ReadonlySet<IrregularityId> = new Set(['extremeSoftStory', 'extremeWeakStory', 'extremeDiscontinuity', 'extremeTorsion']);

const TITLES: Readonly<Record<IrregularityId, string>> = {
  softStory: 'Irregularidad de rigidez – Piso blando', weakStory: 'Irregularidad de resistencia – Piso débil',
  extremeSoftStory: 'Irregularidad extrema de rigidez', extremeWeakStory: 'Irregularidad extrema de resistencia',
  mass: 'Irregularidad de masa o peso', verticalGeometry: 'Irregularidad geométrica vertical',
  discontinuity: 'Discontinuidad en los sistemas resistentes', extremeDiscontinuity: 'Discontinuidad extrema de los sistemas resistentes',
  torsion: 'Irregularidad torsional', extremeTorsion: 'Irregularidad torsional extrema', reentrantCorner: 'Esquinas entrantes',
  diaphragmDiscontinuity: 'Discontinuidad del diafragma', nonParallel: 'Sistemas no paralelos',
};
const STAGES: Readonly<Record<IrregularityId, IrregularityStage>> = {
  softStory: 'postAnalysis', extremeSoftStory: 'postAnalysis', weakStory: 'postAnalysis', extremeWeakStory: 'postAnalysis',
  mass: 'preAnalysis', verticalGeometry: 'preAnalysis', discontinuity: 'preAnalysis', extremeDiscontinuity: 'preAnalysis',
  torsion: 'postAnalysis', extremeTorsion: 'postAnalysis', reentrantCorner: 'preAnalysis', diaphragmDiscontinuity: 'preAnalysis', nonParallel: 'preAnalysis',
};

export const isHeightIrregularity = (id: IrregularityId): id is HeightIrregularity => id in HEIGHT_IRREGULARITY_FACTORS;

/** One comparison the criterion makes: a value against its limit, for a level and direction when it has them. */
export interface IrregularityFinding {
  levelId?: string;
  direction?: IrregularityDirection;
  /** What is compared, e.g. "K N1 / K N2". */
  label: string;
  value: number;
  /** The value at which the irregularity starts, as the criterion states it. */
  limit: number;
  /** How value and limit relate when irregular. */
  relation: '<' | '>';
  irregular: boolean;
}

export interface IrregularityCheck {
  id: IrregularityId;
  group: IrregularityGroup;
  title: string;
  /** Where the norm states it: the table of its edition, "Tabla 11" or "Tabla N° 8". */
  clause: string;
  stage: IrregularityStage;
  extreme: boolean;
  status: IrregularityStatus;
  /** The factor of its table. */
  factor: number;
  /** What it gives Ia or Ip: its factor when irregular, otherwise 1. */
  appliedFactor: number;
  findings: readonly IrregularityFinding[];
  /** The finding that decides it: the worst one. */
  governing?: IrregularityFinding;
  justification: string;
  /** What it still needs, when pending. */
  requires: readonly string[];
}

/** What tells one edition's irregularities from another's: where its tables are, and the limits that changed. */
export interface IrregularityEdition {
  /** The tables of the height (Ia) and plan (Ip) irregularities. */
  heightTable: string;
  planTable: string;
  /** Least net section of a diaphragm, over the full one, below which it is discontinuous. */
  diaphragmNetSection: number;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

function assertPositive(value: number, name: string) {
  if (!(Number.isFinite(value) && value > 0)) throw new RangeError(`${name}: se requiere un valor positivo.`);
}

/** Lateral stiffness of a storey as Table 11 allows: its shear over the relative displacement of its centre of mass, for one load condition. */
export function storyLateralStiffness(storyShear: number, centreOfMassDrift: number): number {
  assertPositive(storyShear, 'Cortante de entrepiso');
  assertPositive(centreOfMassDrift, 'Desplazamiento relativo del centro de masas');
  return storyShear / centreOfMassDrift;
}

/** Storeys bottom to top, in one direction. */
export interface StoryValue { levelId: string; value: number }

/** A floor of the building, bottom to top; roofs and basements are left out of the mass and geometry criteria. */
export interface FloorValue { levelId: string; value: number; kind?: 'roof' | 'basement' }

/** Pairs of adjacent floors where both count: the criterion does not apply to roofs or basements. */
function adjacentPairs(floors: readonly FloorValue[]) {
  return floors.slice(0, -1).map((floor, index) => [floor, floors[index + 1]!] as const).filter(([a, b]) => !a.kind && !b.kind);
}

/**
 * A vertical element and how it sits on what is below it: changing orientation, or with its axis shifted more than
 * 25% of its corresponding dimension. Its share of the storey shear, once the analysis gives it.
 */
export interface VerticalElementAlignment {
  id: string;
  levelId: string;
  direction: IrregularityDirection;
  orientationChange: boolean;
  /** Axis shift over the corresponding dimension of the element. */
  offsetRatio: number;
  shearShare?: number;
}

/** Table 11: an element that changes orientation or shifts its axis more than 25% of its dimension from the floor below. */
export const isMisaligned = (element: Pick<VerticalElementAlignment, 'orientationChange' | 'offsetRatio'>): boolean => element.orientationChange || element.offsetRatio > 0.25;

/** Drifts of one storey at the two ends of the building, in one direction, including accidental eccentricity. */
export interface StoryEndDrifts {
  levelId: string;
  direction: IrregularityDirection;
  /** Δ/h at each end, as the analysis gives them (elastic). */
  ends: readonly [number, number];
}

export interface TorsionInput {
  rigidDiaphragm: boolean;
  /** Table 14 for the predominant material. */
  allowableDrift: number;
  /** Article 50: 0.75 R for regular structures, 0.85 R for irregular ones; elastic to expected drift. */
  displacementFactor: number;
  stories: readonly StoryEndDrifts[];
  /** Directions of different systems: each its own Table 14 limit and article 50 factor, in place of the two above. */
  byDirection?: Readonly<Partial<Record<StoryEndDrifts['direction'], { allowableDrift: number; displacementFactor: number }>>>;
}

/** A re-entrant corner of the plan: its dimensions along x and y, and those of the whole plan. */
export interface ReentrantCorner { x: number; y: number }

/** A diaphragm: its openings against its gross area, and its least net section against the full plan dimension, by direction. */
export interface DiaphragmMeasures {
  levelId?: string;
  grossArea: number;
  openingArea: number;
  /** Least net section over the section with the full plan dimension, for each direction of analysis. */
  netSectionRatio: Readonly<Record<IrregularityDirection, number>>;
}

/** A lateral element at an angle with its direction of analysis, and its share of the storey shear once known. */
export interface NonParallelElement { id: string; levelId: string; direction: IrregularityDirection; angleDegrees: number; shearShare?: number }

/** Table 12: an element whose axis forms 30° or more with its direction of analysis. */
export const isNonParallel = (element: Pick<NonParallelElement, 'angleDegrees'>): boolean => Math.abs(element.angleDegrees) >= 30;

/** Articles 23 and 24: Ia and Ip, each the least factor of its table over both directions, and whether the structure is regular. */
export interface IrregularityFactors {
  ia: number;
  ip: number;
  /** Article 23: regular with no irregularity; undecided while some check is pending and none is irregular. */
  regularity: 'regular' | 'irregular' | 'undetermined';
  /** Some check is still pending: the factors may still drop. */
  provisional: boolean;
  activeHeight: readonly HeightIrregularity[];
  activePlan: readonly PlanIrregularity[];
}

export function irregularityFactors(checks: readonly IrregularityCheck[]): IrregularityFactors {
  const irregular = checks.filter((item) => item.status === 'irregular'), pending = checks.some((item) => item.status === 'pending');
  const least = (group: IrregularityGroup) => Math.min(1, ...irregular.filter((item) => item.group === group).map((item) => item.factor));
  return {
    ia: least('height'), ip: least('plan'),
    regularity: irregular.length ? 'irregular' : pending ? 'undetermined' : 'regular',
    provisional: pending,
    activeHeight: irregular.filter((item) => item.group === 'height').map((item) => item.id as HeightIrregularity),
    activePlan: irregular.filter((item) => item.group === 'plan').map((item) => item.id as PlanIrregularity),
  };
}

/** The irregularities of an edition: the criteria above, with its tables and its limits. */
export function e030Irregularities(edition: IrregularityEdition) {
  function check(id: IrregularityId, status: IrregularityStatus, findings: readonly IrregularityFinding[], justification: string, requires: readonly string[] = []): IrregularityCheck {
    const height = isHeightIrregularity(id), factor = height ? HEIGHT_IRREGULARITY_FACTORS[id] : PLAN_IRREGULARITY_FACTORS[id as PlanIrregularity];
    // The worst finding: the irregular one furthest past its limit, otherwise the closest to it.
    const severity = (finding: IrregularityFinding) => (finding.relation === '<' ? finding.limit - finding.value : finding.value - finding.limit) / (Math.abs(finding.limit) || 1);
    const governing = [...findings].sort((a, b) => severity(b) - severity(a))[0];
    return {
      id, group: height ? 'height' : 'plan', title: TITLES[id], clause: height ? edition.heightTable : edition.planTable, stage: STAGES[id], extreme: EXTREME_IRREGULARITIES.has(id),
      status, factor, appliedFactor: status === 'irregular' ? factor : 1, findings, ...(governing ? { governing } : {}), justification, requires,
    };
  }

  /** A check that cannot be decided yet. */
  function pendingIrregularity(id: IrregularityId, requires: readonly string[], justification = 'Faltan datos para evaluarla.'): IrregularityCheck {
    return check(id, 'pending', [], justification, requires);
  }

  const fromFindings = (id: IrregularityId, findings: readonly IrregularityFinding[], irregular: string, regular: string) =>
    check(id, findings.some((finding) => finding.irregular) ? 'irregular' : 'regular', findings, findings.some((finding) => finding.irregular) ? irregular : regular);

  /**
   * Stiffness: a storey softer than 70% of the one above or 80% of the mean of the three above is a soft storey;
   * than 60% or 70%, an extreme one. Storeys bottom to top, each direction apart.
   */
  function stiffnessIrregularities(byDirection: Readonly<Partial<Record<IrregularityDirection, readonly StoryValue[]>>>): [IrregularityCheck, IrregularityCheck] {
    const findings = (upperLimit: number, meanLimit: number) => Object.entries(byDirection).flatMap(([direction, stories]) => stories!.flatMap((story, index) => {
      const above = stories!.slice(index + 1);
      for (const item of [story, ...above]) assertPositive(item.value, `Rigidez lateral ${item.levelId}`);
      const result: IrregularityFinding[] = [];
      const upper = above[0];
      if (upper) result.push({ levelId: story.levelId, direction: direction as IrregularityDirection, label: `K ${story.levelId} / K ${upper.levelId}`, value: story.value / upper.value, limit: upperLimit, relation: '<', irregular: story.value < upperLimit * upper.value });
      if (above.length >= 3) {
        const mean = above.slice(0, 3).reduce((sum, item) => sum + item.value, 0) / 3;
        result.push({ levelId: story.levelId, direction: direction as IrregularityDirection, label: `K ${story.levelId} / K media de ${above.slice(0, 3).map((item) => item.levelId).join(', ')}`, value: story.value / mean, limit: meanLimit, relation: '<', irregular: story.value < meanLimit * mean });
      }
      return result;
    }));
    const ordinary = findings(0.7, 0.8), extreme = findings(0.6, 0.7);
    const single = !ordinary.length;
    const none = 'Con un solo entrepiso no hay entrepiso superior con el que compararlo.';
    return [
      single ? check('softStory', 'notApplicable', [], none) : fromFindings('softStory', ordinary, 'Algún entrepiso tiene una rigidez lateral menor que 70% de la del superior o que 80% de la media de los tres superiores.', 'Ningún entrepiso baja de 70% de la rigidez del superior ni de 80% de la media de los tres superiores.'),
      single ? check('extremeSoftStory', 'notApplicable', [], none) : fromFindings('extremeSoftStory', extreme, 'Algún entrepiso tiene una rigidez lateral menor que 60% de la del superior o que 70% de la media de los tres superiores.', 'Ningún entrepiso baja de 60% de la rigidez del superior ni de 70% de la media de los tres superiores.'),
    ];
  }

  /** Strength: a storey with less than 80% of the shear strength of the one above is weak; less than 65%, extremely. */
  function strengthIrregularities(byDirection: Readonly<Partial<Record<IrregularityDirection, readonly StoryValue[]>>>): [IrregularityCheck, IrregularityCheck] {
    const findings = (limit: number) => Object.entries(byDirection).flatMap(([direction, stories]) => stories!.slice(0, -1).map((story, index) => {
      const upper = stories![index + 1]!;
      assertPositive(story.value, `Resistencia ${story.levelId}`); assertPositive(upper.value, `Resistencia ${upper.levelId}`);
      return { levelId: story.levelId, direction: direction as IrregularityDirection, label: `V res ${story.levelId} / V res ${upper.levelId}`, value: story.value / upper.value, limit, relation: '<' as const, irregular: story.value < limit * upper.value };
    }));
    const ordinary = findings(0.8), extreme = findings(0.65);
    const none = 'Con un solo entrepiso no hay entrepiso superior con el que compararlo.';
    return [
      !ordinary.length ? check('weakStory', 'notApplicable', [], none) : fromFindings('weakStory', ordinary, 'Algún entrepiso resiste menos que 80% de la fuerza cortante que resiste el superior.', 'Ningún entrepiso resiste menos que 80% de la fuerza cortante que resiste el superior.'),
      !extreme.length ? check('extremeWeakStory', 'notApplicable', [], none) : fromFindings('extremeWeakStory', extreme, 'Algún entrepiso resiste menos que 65% de la fuerza cortante que resiste el superior.', 'Ningún entrepiso resiste menos que 65% de la fuerza cortante que resiste el superior.'),
    ];
  }

  /** Mass: a floor weighing more than 1.5 times an adjacent one, its weight as the edition's seismic weight. */
  function massIrregularity(floors: readonly FloorValue[]): IrregularityCheck {
    const pairs = adjacentPairs(floors);
    if (!pairs.length) return check('mass', 'notApplicable', [], 'No hay dos pisos adyacentes que no sean azotea ni sótano.');
    const findings = pairs.flatMap(([a, b]) => {
      assertPositive(a.value, `Peso ${a.levelId}`); assertPositive(b.value, `Peso ${b.levelId}`);
      return [[a, b], [b, a]].map(([one, other]) => ({ levelId: one!.levelId, label: `P ${one!.levelId} / P ${other!.levelId}`, value: one!.value / other!.value, limit: 1.5, relation: '>' as const, irregular: one!.value > 1.5 * other!.value }));
    });
    return fromFindings('mass', findings, 'El peso de algún piso supera 1,5 veces el de un piso adyacente.', 'Ningún piso pesa más de 1,5 veces un piso adyacente; azoteas y sótanos no se comparan.');
  }

  /** Vertical geometry: in either direction, the plan dimension of the lateral system over 1.3 times that of an adjacent floor. */
  function verticalGeometryIrregularity(byDirection: Readonly<Partial<Record<IrregularityDirection, readonly FloorValue[]>>>): IrregularityCheck {
    const findings = Object.entries(byDirection).flatMap(([direction, floors]) => adjacentPairs(floors!).flatMap(([a, b]) => {
      assertPositive(a.value, `Dimensión ${a.levelId}`); assertPositive(b.value, `Dimensión ${b.levelId}`);
      return [[a, b], [b, a]].map(([one, other]) => ({ levelId: one!.levelId, direction: direction as IrregularityDirection, label: `L${direction} ${one!.levelId} / L${direction} ${other!.levelId}`, value: one!.value / other!.value, limit: 1.3, relation: '>' as const, irregular: one!.value > 1.3 * other!.value }));
    }));
    if (!findings.length) return check('verticalGeometry', 'notApplicable', [], 'No hay dos pisos adyacentes que no sean azotea ni sótano.');
    return fromFindings('verticalGeometry', findings, 'La dimensión en planta del sistema resistente de algún piso supera 1,3 veces la de un piso adyacente.', 'En ningún piso la dimensión en planta del sistema resistente supera 1,3 veces la de un piso adyacente.');
  }

  /** Discontinuity: an element taking more than 10% of the shear and misaligned; extreme when such elements take more than 25%. */
  function discontinuityIrregularities(elements: readonly VerticalElementAlignment[]): [IrregularityCheck, IrregularityCheck] {
    const misaligned = elements.filter(isMisaligned);
    if (!misaligned.length) {
      const text = 'Ningún elemento resistente cambia de orientación ni desplaza su eje más de 25% de su dimensión respecto del piso inferior.';
      return [check('discontinuity', 'regular', [], text), check('extremeDiscontinuity', 'regular', [], text)];
    }
    const unknown = misaligned.filter((element) => element.shearShare === undefined);
    if (unknown.length) {
      const requires = ['Fuerza cortante de cada elemento desalineado y del entrepiso (análisis sísmico)'];
      const text = `${misaligned.length} elemento(s) desalineado(s) (${misaligned.slice(0, 4).map((element) => `${element.id}/${element.levelId}`).join(', ')}${misaligned.length > 4 ? '…' : ''}): falta su parte de la fuerza cortante.`;
      return [pendingIrregularity('discontinuity', requires, text), pendingIrregularity('extremeDiscontinuity', requires, text)];
    }
    const share = misaligned.map((element) => ({ levelId: element.levelId, direction: element.direction, label: `V ${element.id} / V entrepiso`, value: element.shearShare!, limit: 0.1, relation: '>' as const, irregular: element.shearShare! > 0.1 }));
    const discontinuous = misaligned.filter((element) => element.shearShare! > 0.1);
    const totals = new Map<string, IrregularityFinding>();
    for (const element of discontinuous) {
      const key = `${element.levelId}|${element.direction}`, previous = totals.get(key)?.value ?? 0, value = previous + element.shearShare!;
      totals.set(key, { levelId: element.levelId, direction: element.direction, label: `Σ V discontinuos / V entrepiso ${element.levelId}`, value, limit: 0.25, relation: '>', irregular: value > 0.25 });
    }
    return [
      fromFindings('discontinuity', share, 'Un elemento desalineado resiste más de 10% de la fuerza cortante.', 'Los elementos desalineados resisten menos de 10% de la fuerza cortante cada uno.'),
      discontinuous.length
        ? fromFindings('extremeDiscontinuity', [...totals.values()], 'Los elementos discontinuos resisten más de 25% de la fuerza cortante total.', 'Los elementos discontinuos no superan 25% de la fuerza cortante total.')
        : check('extremeDiscontinuity', 'regular', share, 'No hay elementos discontinuos que resistan más de 10% de la fuerza cortante.'),
    ];
  }

  /**
   * Torsion: in a storey whose largest drift exceeds half of the drift limit, the largest drift at an end over the
   * mean of both ends above 1.3, or above 1.5 for the extreme one. Only with rigid diaphragms.
   */
  function torsionIrregularities(input: TorsionInput): [IrregularityCheck, IrregularityCheck] {
    if (!input.rigidDiaphragm) {
      const text = 'Solo se aplica a edificios con diafragmas rígidos.';
      return [check('torsion', 'notApplicable', [], text), check('extremeTorsion', 'notApplicable', [], text)];
    }
    const own = (story: StoryEndDrifts) => input.byDirection?.[story.direction] ?? input;
    for (const values of [input, ...Object.values(input.byDirection ?? {})]) { assertPositive(values!.allowableDrift, 'Distorsión permisible'); assertPositive(values!.displacementFactor, 'Factor de desplazamientos'); }
    const applicable = input.stories.filter((story) => Math.max(...story.ends.map(Math.abs)) * own(story).displacementFactor > 0.5 * own(story).allowableDrift);
    if (!applicable.length) {
      // The story nearest its own limit says why.
      const nearest = input.stories.map((story) => ({ drift: Math.max(...story.ends.map(Math.abs)) * own(story).displacementFactor, limit: own(story).allowableDrift }))
        .reduce((best, item) => item.drift / item.limit > best.drift / best.limit ? item : best, { drift: 0, limit: input.allowableDrift });
      const text = `La mayor distorsión de entrepiso (${nearest.drift.toFixed(5)}) no supera 50% de la permisible (${(0.5 * nearest.limit).toFixed(5)}): el criterio no se aplica.`;
      return [check('torsion', 'notApplicable', [], text), check('extremeTorsion', 'notApplicable', [], text)];
    }
    const findings = (limit: number) => applicable.map((story) => {
      const [a, b] = story.ends.map(Math.abs) as [number, number], mean = (a + b) / 2, ratio = Math.max(a, b) / mean;
      return { levelId: story.levelId, direction: story.direction, label: `Δmáx / Δprom ${story.levelId}`, value: ratio, limit, relation: '>' as const, irregular: ratio > limit };
    });
    return [
      fromFindings('torsion', findings(1.3), 'En algún entrepiso el desplazamiento relativo máximo en un extremo supera 1,3 veces el promedio de ambos extremos.', 'Ningún entrepiso supera 1,3 veces el desplazamiento relativo promedio de sus extremos.'),
      fromFindings('extremeTorsion', findings(1.5), 'En algún entrepiso el desplazamiento relativo máximo en un extremo supera 1,5 veces el promedio de ambos extremos.', 'Ningún entrepiso supera 1,5 veces el desplazamiento relativo promedio de sus extremos.'),
    ];
  }

  /** Re-entrant corners: both dimensions over 20% of the plan's. */
  function reentrantCornerIrregularity(corners: readonly ReentrantCorner[], plan: { x: number; y: number }): IrregularityCheck {
    assertPositive(plan.x, 'Dimensión total en x'); assertPositive(plan.y, 'Dimensión total en y');
    if (!corners.length) return check('reentrantCorner', 'regular', [], 'La planta no tiene esquinas entrantes.');
    const findings = corners.map((corner, index) => {
      const value = Math.min(corner.x / plan.x, corner.y / plan.y);
      return { label: `Esquina ${index + 1}: menor de ${percent(corner.x / plan.x)} en x y ${percent(corner.y / plan.y)} en y`, value, limit: 0.2, relation: '>' as const, irregular: value > 0.2 };
    });
    return fromFindings('reentrantCorner', findings, 'Una esquina entrante supera 20% de la dimensión total en planta en ambas direcciones.', 'Ninguna esquina entrante supera 20% de la dimensión total en planta en ambas direcciones.');
  }

  /**
   * Diaphragm discontinuity: openings over 50% of the gross area, or a section with less than the edition's share of
   * the full one. Abrupt discontinuities or important changes of stiffness, the norm's first case, are the engineer's call.
   */
  function diaphragmIrregularity(diaphragms: readonly DiaphragmMeasures[]): IrregularityCheck {
    const section = edition.diaphragmNetSection;
    const findings = diaphragms.flatMap((diaphragm) => {
      assertPositive(diaphragm.grossArea, 'Área bruta del diafragma');
      const at = diaphragm.levelId ? { levelId: diaphragm.levelId } : {};
      return [
        { ...at, label: 'Aberturas / área bruta', value: diaphragm.openingArea / diaphragm.grossArea, limit: 0.5, relation: '>' as const, irregular: diaphragm.openingArea > 0.5 * diaphragm.grossArea },
        ...(['x', 'y'] as const).map((direction) => ({ ...at, direction, label: `Sección neta mínima / sección total (${direction})`, value: diaphragm.netSectionRatio[direction], limit: section, relation: '<' as const, irregular: diaphragm.netSectionRatio[direction] < section })),
      ];
    });
    const result = fromFindings('diaphragmDiscontinuity', findings, `El diafragma tiene aberturas mayores que 50% de su área bruta o una sección neta menor que ${percent(section)} de la total.`, 'Aberturas y secciones netas dentro de lo permitido.');
    return { ...result, justification: `${result.justification} Las discontinuidades abruptas o variaciones importantes de rigidez quedan a criterio del proyectista.` };
  }

  /** Non-parallel systems: not when the axes form less than 30°, nor when those elements take less than 10% of the storey shear. */
  function nonParallelIrregularity(elements: readonly NonParallelElement[]): IrregularityCheck {
    const skewed = elements.filter(isNonParallel);
    if (!skewed.length) return check('nonParallel', 'regular', [], 'Todos los elementos resistentes forman con su dirección de análisis ángulos menores que 30°.');
    if (skewed.some((element) => element.shearShare === undefined)) {
      return pendingIrregularity('nonParallel', ['Fuerza cortante de los elementos no paralelos y del entrepiso (análisis sísmico)'], `${skewed.length} elemento(s) a 30° o más: falta su parte de la fuerza cortante.`);
    }
    const totals = new Map<string, IrregularityFinding>();
    for (const element of skewed) {
      const key = `${element.levelId}|${element.direction}`, value = (totals.get(key)?.value ?? 0) + element.shearShare!;
      totals.set(key, { levelId: element.levelId, direction: element.direction, label: `Σ V no paralelos / V entrepiso ${element.levelId}`, value, limit: 0.1, relation: '>', irregular: value >= 0.1 });
    }
    return fromFindings('nonParallel', [...totals.values()], 'Elementos a 30° o más resisten 10% o más de la fuerza cortante del piso.', 'Los elementos a 30° o más resisten menos de 10% de la fuerza cortante del piso.');
  }

  return {
    HEIGHT_IRREGULARITY_FACTORS, PLAN_IRREGULARITY_FACTORS, EXTREME_IRREGULARITIES, isHeightIrregularity, pendingIrregularity, storyLateralStiffness,
    stiffnessIrregularities, strengthIrregularities, massIrregularity, verticalGeometryIrregularity, isMisaligned, discontinuityIrregularities,
    torsionIrregularities, reentrantCornerIrregularity, diaphragmIrregularity, isNonParallel, nonParallelIrregularity, irregularityFactors,
  } as const;
}

/** The irregularities of this edition (Tables 11 to 13), as one part of it. */
export const E030Irregularities2026 = e030Irregularities({ heightTable: 'Tabla 11', planTable: 'Tabla 12', diaphragmNetSection: 0.5 });

export const {
  pendingIrregularity, stiffnessIrregularities, strengthIrregularities, massIrregularity, verticalGeometryIrregularity,
  discontinuityIrregularities, torsionIrregularities, reentrantCornerIrregularity, diaphragmIrregularity, nonParallelIrregularity,
} = E030Irregularities2026;
