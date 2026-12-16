import { buildingLevelDimensions } from '@app-alba/analysis-core/analysis/mass/BuildingLevelDimensions';
import { analysisLevels } from './stairBox.js';
import { referenceCase, withAccidentalTorsion } from './seismicCases.js';
import type { DirectionResponse, IrregularityEvaluationInput } from '@app-alba/building-analysis/irregularity';
import { analysisSystems } from './structuralSystem.js';
import { projectE030 } from './norms.js';
import type { EngineSummary, StructuralAnalysisResult } from '../../shared/contracts.js';
import type { JobRecords, ProjectSettings } from './ProjectDocument.js';

const DIRECTIONS = ['x', 'y'] as const;

/**
 * The seismic response of one direction, as the evaluation reads it: the stiffness from the case without
 * accidental eccentricity (or the modal one, its shear before scaling, as its drifts are), the ends from the cases
 * with it. kN and m, as the results are stored.
 */
/** The case of a direction the stiffness, the wall shears and the storey strength are read from: its earthquake alone. */
const baseCase = (engine: EngineSummary, direction: 'x' | 'y') => { const own = referenceCase(engine, direction); return own?.stories?.length ? own : undefined; };
/**
 * The cases of a direction with its accidental eccentricity, signed, as its ends are compared: its earthquake with its
 * torsion one way and the other; a modal case, or results saved earlier, carry it in themselves.
 */
const torsionalCases = (engine: EngineSummary, direction: 'x' | 'y') => {
  const separate = withAccidentalTorsion(engine, direction);
  return separate.length ? separate : engine.cases.filter((item) => item.direction === direction && item.converged && item.accidentalTorsion && item.role !== 'component' && item.stories?.length);
};

function directionResponse(analysis: StructuralAnalysisResult, engine: EngineSummary, direction: 'x' | 'y'): DirectionResponse | undefined {
  const base = baseCase(engine, direction);
  if (!base) return undefined;
  const modal = base.modal ? engine.modal?.directions.find((item) => item.caseId === base.caseId) : undefined;
  const shear = (levelId: string) => modal
    ? modal.stories.find((story) => story.levelId === levelId)!.storyShearKN / modal.scaleFactor
    : analysis.levels.find((level) => level.id === levelId)!.storyShearKN;
  const torsional = torsionalCases(engine, direction);
  const withEnds = (torsional.length ? torsional : [base]).flatMap((item) => item.stories!);
  return {
    stiffness: base.stories!.map((story) => ({ levelId: story.levelId, storyShear: shear(story.levelId), centreOfMassDrift: (direction === 'x' ? story.master.driftX : story.master.driftY) * story.storyHeight })),
    ...(withEnds.every((story) => story.ends) ? { ends: withEnds.map((story) => ({ levelId: story.levelId, ends: story.ends![direction] })) } : {}),
    wallShears: base.wallActions.filter((action) => action.direction === direction).map((action) => ({ wallId: action.wallId, levelId: action.levelId, shear: action.shear })),
    accidentalTorsion: torsional.length > 0,
  };
}

/** What the current results of a project give the irregularity evaluation; what they do not give is left out, to stay pending. */
export function irregularityInput(settings: ProjectSettings, records: JobRecords, engineId?: string): IrregularityEvaluationInput {
  // The storeys of the building, a stair box's left out: the last is the roof, left out of the mass and geometry criteria.
  const building = settings.building, storeys = analysisLevels(settings, building.levels);
  const dimensions = buildingLevelDimensions(storeys, building.slabThickness);
  const levels = storeys.map((level, index) => ({ id: level.id, elevation: dimensions[index]!.elevation, ...(index === storeys.length - 1 ? { kind: 'roof' as const } : {}) }));
  const metering = (records.verification ?? records.metering)?.data, analysis = records.analysis?.data;
  const engine = analysis && (analysis.engines.find((item) => item.engine === engineId) ?? analysis.engines[0]);
  const responses = analysis && engine ? DIRECTIONS.flatMap((direction) => { const response = directionResponse(analysis, engine, direction); return response ? [[direction, response] as const] : []; }) : [];
  const strength = (() => {
    // Every case and storey: the summary keeps only the governing case of each.
    const summary = records['local-shear']?.data.global?.rows;
    if (!summary || !engine || responses.length < DIRECTIONS.length) return undefined;
    // The case of the direction alone when step 7 checked it; otherwise the design case of the direction it checked
    // (an envelope or combination), the same for every storey so that they are compared alike.
    const rows = Object.fromEntries(DIRECTIONS.map((direction) => {
      const own = summary.filter((row) => row.engine === engine.engine && row.direction === direction);
      const covers = (caseId: string) => levels.every((level) => own.some((row) => row.caseId === caseId && row.levelId === level.id));
      const base = baseCase(engine, direction)?.caseId, caseId = base && covers(base) ? base : [...new Set(own.map((row) => row.caseId))].find(covers);
      return [direction, levels.map((level) => ({ levelId: level.id, strength: own.find((row) => row.caseId === caseId && row.levelId === level.id)?.capacity }))];
    }));
    return Object.values(rows).every((list) => list.every((row) => row.strength !== undefined)) ? rows as NonNullable<IrregularityEvaluationInput['strength']> : undefined;
  })();
  const seismic = building.seismicParameters, systems = analysisSystems(settings), e030 = projectE030(settings);
  const { directionSystemParameters } = e030.systems;
  return {
    edition: seismic.edition,
    levels,
    ...(metering?.plan ? { plan: { walls: metering.plan.walls, slabs: metering.plan.slabs, lintels: metering.plan.lintels, ...(metering.plan.columns ? { columns: metering.plan.columns } : {}) } } : {}),
    ...(metering ? { weights: Object.fromEntries(metering.levels.map((level) => [level.id, level.seismicWeight])) } : {}),
    ...(analysis && responses.length === DIRECTIONS.length ? { analysis: {
      reductionFactor: analysis.seismic.reductionFactor,
      // The model ties every floor to a rigid diaphragm.
      rigidDiaphragm: true,
      allowableDrift: e030.driftAndSeparation.driftLimit(systems ? directionSystemParameters(systems.x).driftMaterial : 'masonry'),
      // Directions of their own systems: each its R (analysis) and Table 14 row.
      ...(systems && analysis.seismic.directions ? { byDirection: Object.fromEntries(DIRECTIONS.map((direction) => [direction, { reductionFactor: analysis.seismic.directions![direction].reductionFactor, allowableDrift: e030.driftAndSeparation.driftLimit(directionSystemParameters(systems[direction]).driftMaterial) }])) } : {}),
      directions: Object.fromEntries(responses),
    } } : {}),
    ...(strength ? { strength } : {}),
    ...(seismic ? { building: { category: seismic.category, zone: seismic.zone } } : {}),
  };
}
