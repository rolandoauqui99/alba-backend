import { StoryDisplacementSampler } from '@app-alba/structural-core';
import {modelWallSummary} from './ProjectModelSummary.js';
import type { EngineSolution, ProjectComputation } from '@app-alba/structural-analysis/project';
import type { SpatialStaticAnalysisResult } from '@app-alba/structural-core';
import type { EngineCaseSummary, EngineSummary, StructuralAnalysisResult } from '../shared/contracts.js';


/**
 * Selects the workflow outputs the interface presents. Only reads values; model coordinates
 * are moved back to the drawing system so that they overlay the AutoCAD plan.
 */
export function summarizeProjectAnalysis(prepared: ProjectComputation, solution: EngineSolution, analysisId: string): StructuralAnalysisResult {
  const { audit } = prepared;
  const { translation } = audit.placement;
  const toDrawing = (point: { x: number; y: number }) => ({ x: point.x - translation.x, y: point.y - translation.y });
  const nodes = new Map(audit.model.nodes.map((node) => [node.id, node]));
  const forces = new Map(audit.seismic.forces.map((force) => [String(force.level), force]));
  const rigidity = new Map(audit.rigidity.levels.map((level) => [level.levelId, level]));
  const modal = solution.internal.openSees?.modal;
  const modalShear = (levelId: string, direction: 'x' | 'y') => modal!.directions.find((item) => item.direction === direction)!.stories.find((story) => story.levelId === levelId)!.storyShearKN;
  // Directions of their own systems: each its own static story shear (the level's forces above it, of that direction).
  const directional = audit.seismic.directions && ((direction: 'x' | 'y', index: number) => audit.seismic.directions![direction].forces.slice(index).reduce((sum, force) => sum + force.forceKN, 0));
  const levels = prepared.levels.map((level, index) => {
    const stiffness = rigidity.get(level.id)!;
    return {
      id: level.id,
      elevation: level.elevation,
      seismicWeightKN: audit.mass.levels[index]!.result.totalWeight,
      centerOfMass: audit.mass.levels[index]!.result.centerOfMass,
      centerOfRigidity: toDrawing(stiffness.centerOfRigidity),
      naturalEccentricity: { x: stiffness.deltaX, y: stiffness.deltaY },
      lateralStiffness: { x: stiffness.kx, y: stiffness.ky },
      forceKN: forces.get(level.id)!.forceKN,
      storyShearKN: prepared.levels.slice(index).reduce((sum, upper) => sum + forces.get(upper.id)!.forceKN, 0),
      ...(modal?.directions.length === 2 ? { designStoryShearKN: { x: modalShear(level.id, 'x'), y: modalShear(level.id, 'y') } }
        : directional ? { designStoryShearKN: { x: directional('x', index), y: directional('y', index) } } : {}),
    };
  });
  const { internal } = solution;
  const directions=new Map<string,'x'|'y'>([[audit.config.seismic.caseNames.x,'x'],[audit.config.seismic.caseNames.y,'y']]);
  const seismicCases=audit.torsion?.application.cases??[];
  // Each case the engineer ran: an earthquake alone (reference), an accidental torsion alone (component), or patterns of both (case).
  const roles=new Map<string,NonNullable<EngineCaseSummary['role']>>();
  for(const c of seismicCases){directions.set(c.id,c.direction);roles.set(c.id,c.kind==='lateral'?'reference':c.kind==='accidental-torsion'?'component':'case');}
  const accidental=new Set(seismicCases.filter(c=>c.kind==='accidental-torsion').map(c=>c.id));
  // The response spectrum cases: each the earthquake of its direction, with its accidental torsion where it is eccentric.
  for(const c of audit.model.modalSpectral?.cases??[]){directions.set(c.id,c.direction);roles.set(c.id,'reference');if(c.eccentricity>0)accidental.add(c.id);}
  const engines = [internal.openSees, internal.etabs, internal.sap2000, internal.simplified]
    .filter((result): result is SpatialStaticAnalysisResult => !!result)
    .map(result=>engineSummary(result,directions,accidental,roles,audit.model,translation));
  const comparisons = solution.pairComparisons;
  // The moments of the accidental eccentricity, each with the force of its level the earthquake of its direction applies.
  const rows = audit.torsion?.rows ?? [], lateral = (row: (typeof rows)[number]) => rows.find((other) => other.ratio === 0 && other.levelId === row.levelId && other.direction === row.direction);
  const accidentalTorsion = rows.filter((row) => row.ratio > 0 && row.eccentricity > 0).flatMap((row) => { const own = lateral(row); return own ? [{ levelId: row.levelId, direction: row.direction, dimension: row.dimension,
    ratio: row.ratio, eccentricity: row.eccentricity, force: Math.abs(row.direction === 'x' ? own.fx : own.fy), moment: Math.abs(row.accidentalMoment) }] : []; });
  return {
    analysisId,
    modelId: audit.config.id,
    generatedAt: new Date().toISOString(),
    seismic: {
      level: audit.config.seismic.level,
      zoneFactor: audit.seismic.input.zoneFactor,
      useFactor: audit.seismic.input.useFactor,
      soilFactor: audit.seismic.input.soilFactor,
      amplificationFactor: audit.seismic.baseShear.effectiveAmplificationFactor,
      reductionFactor: audit.seismic.input.reductionFactor,
      periodSeconds: audit.seismic.periodSeconds,
      coefficient: audit.seismic.baseShear.coefficient,
      seismicWeightKN: audit.mass.totalWeight,
      baseShearKN: audit.seismic.baseShear.baseShearKN,
      ...(audit.seismic.directions ? { directions: Object.fromEntries((['x', 'y'] as const).map((direction) => {
        const own = audit.seismic.directions![direction];
        return [direction, { system: own.system, reductionFactor: own.input.reductionFactor, periodSeconds: own.periodSeconds, amplificationFactor: own.baseShear.effectiveAmplificationFactor, coefficient: own.baseShear.coefficient, baseShearKN: own.baseShear.baseShearKN }];
      })) as NonNullable<StructuralAnalysisResult['seismic']['directions']> } : {}),
    },
    levels,
    walls:modelWallSummary(audit.model,translation),
    engines,
    ...(comparisons.length ? {
      comparison: {
        allWithinTolerance: comparisons.every((pair) => pair.allWithinTolerance),
        maximumRelativeDifference: Math.max(0, ...comparisons.flatMap((pair) => pair.rows.map((row) => row.relativeDifference))),
      },
    } : {}),
    ...(accidentalTorsion.length ? { accidentalTorsion: [...new Map(accidentalTorsion.map((row) => [`${row.levelId}|${row.direction}`, row])).values()] } : {}),
    warnings: [...new Set([...solution.warnings, ...(modal ? modalWarnings(modal, engines) : [])])],
  };
}

/** Six significant figures: what a result shows and combines, at a fraction of what the project file would keep. */
const figures = (value: number) => Number(value.toPrecision(6));
const compactForces = (forces: SpatialStaticAnalysisResult['cases'][number]['elementForces']) => forces ? { elementForces: forces.map(({ elementId, forces: values }) => ({ elementId, forces: values.map(figures) })) } : {};

function compactShape(shape: NonNullable<SpatialStaticAnalysisResult['modal']>['shapes'][number]) {
  return { ...shape, nodes: shape.nodes.map(({ nodeId, ux, uy, uz, rx, ry, rz }) => ({ nodeId, ux: figures(ux), uy: figures(uy), uz: figures(uz), rx: figures(rx), ry: figures(ry), rz: figures(rz) })) };
}

function modalWarnings(modal: NonNullable<SpatialStaticAnalysisResult['modal']>, engines: readonly EngineSummary[]): string[] {
  return [
    ...modal.directions.filter((direction) => !direction.massCompliant).map((direction) => `Modal ${direction.caseId}: la masa participante no llega al 90%. Aumenta el número de modos.`),
    ...modal.directions.flatMap((direction) => direction.stories.filter((story) => story.driftStatus === 'fail').map((story) => `Modal ${direction.caseId}/${story.levelId}: deriva inelástica sobre el límite en ${story.governingWallId}.`)),
  ];
}

function engineSummary(result: SpatialStaticAnalysisResult,directions:ReadonlyMap<string,'x'|'y'>,accidental:ReadonlySet<string>,roles:ReadonlyMap<string,NonNullable<EngineCaseSummary['role']>>,model:import('@app-alba/structural-core').SpatialStructuralModel,translation:{x:number;y:number}): EngineSummary {
  // Storey displacements are read from the diaphragms, the same way for every engine.
  const sampler = new StoryDisplacementSampler(model);
  return {
    engine: result.engine,
    frames:presentationFrames(model,translation,result.engine),
    ...(result.modal?{modes:result.modal.shapes.map(compactShape),modal:{combination:result.modal.combination,...(result.modal.spectrum?{spectrum:result.modal.spectrum}:{}),...(result.modal.spectra?{spectra:result.modal.spectra}:{}),modes:result.modal.modes,directions:result.modal.directions}}:{}),
    diagnostics: result.diagnostics,
    cases: [...result.cases.map((loadCase) => ({
      caseId: loadCase.caseId,...(directions.get(loadCase.caseId)?{direction:directions.get(loadCase.caseId)!}:{}),accidentalTorsion:accidental.has(loadCase.caseId),...(roles.get(loadCase.caseId)?{role:roles.get(loadCase.caseId)!}:{}),
      converged: loadCase.converged,
      equilibriumError: loadCase.equilibriumError,
      levels: loadCase.levels,
      wallActions: loadCase.wallActions,
      ...compactForces(loadCase.elementForces),
      ...(loadCase.details?{details:{...loadCase.details,nodes:loadCase.details.nodes.map(n=>({...n,x:n.x-translation.x,y:n.y-translation.y}))}}:{}),
      drifts: loadCase.details?.drifts.map(({ wallId, levelId, height, driftX, driftY }) => ({ wallId, levelId, height, driftX, driftY })) ?? [],
      stories: sampler.storyDisplacements(loadCase.levels),
    })), ...(result.modal?.cases ?? []).map((loadCase) => ({
      caseId: loadCase.caseId, direction: directions.get(loadCase.caseId)!, modal: true, accidentalTorsion: accidental.has(loadCase.caseId),
      ...(roles.get(loadCase.caseId) ? { role: roles.get(loadCase.caseId)! } : {}),
      converged: loadCase.converged, equilibriumError: loadCase.equilibriumError, levels: loadCase.levels, wallActions: loadCase.wallActions, ...compactForces(loadCase.elementForces),
      drifts: loadCase.modalDrifts ?? [],
      ...(loadCase.storyDisplacements ? { stories: loadCase.storyDisplacements } : {}),
    }))],
  };
}

export function flattenFiles(files: Readonly<Record<string, string | Readonly<Record<string, string>>>>, prefix = ''): Record<string, string> {
  return Object.fromEntries(Object.entries(files).flatMap(([key, value]) => typeof value === 'string'
    ? [[`${prefix}${key}`, value]]
    : Object.entries(flattenFiles(value, `${prefix}${key}.`))));
}

/** Engine-local axes are explicit metadata; rendering never guesses a force convention. */
function presentationFrames(model:import('@app-alba/structural-core').SpatialStructuralModel,t:{x:number;y:number},engine:string):import('../shared/contracts.js').AnalysisFrameGeometry[]{
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));const frames=[...model.wallPiers.map(f=>({id:f.id,levelId:f.levelId,wallId:f.wallId,a:f.startNodeId,b:f.endNodeId})),...model.lintels.map(f=>({id:f.id,levelId:f.levelId,wallId:'',a:f.startNodeId,b:f.endNodeId})),...model.rigidArms.map(f=>({id:f.id,levelId:f.levelId,wallId:f.wallId,a:f.centerNodeId,b:f.faceNodeId})),...(model.sillFrames??[]).map(f=>({id:f.id,levelId:f.levelId,wallId:f.wallId??'',a:f.startNodeId,b:f.endNodeId}))];
 return frames.map(f=>{const a=nodes.get(f.a)!,b=nodes.get(f.b)!,horizontal=Math.hypot(b.x-a.x,b.y-a.y),vertical=horizontal<1e-10;const local2:readonly [number,number,number]=vertical?(engine==='opensees'?[0,-1,0]:[1,0,0]):[0,0,1];const local3:readonly [number,number,number]=vertical?(engine==='opensees'?[1,0,0]:[0,1,0]):[(b.y-a.y)/horizontal,-(b.x-a.x)/horizontal,0];return {id:f.id,levelId:f.levelId,wallId:f.wallId,start:{x:a.x-t.x,y:a.y-t.y,z:a.z},end:{x:b.x-t.x,y:b.y-t.y,z:b.z},local2,local3};});
}
