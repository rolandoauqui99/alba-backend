import { eItemTypeElm, type EtabsClient, type cAnalysisResultsJointDisplResult, type cAnalysisResultsFrameForceResult,
  type cAnalysisResultsBaseReactResult } from 'csi-ts';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { DetailedAnalysisResults, FrameStation, SixForces } from '@app-alba/structural-core/domain/DetailedAnalysisResults';

/**
 * A frame's stations as the model draws it, from those of a frame the program keeps the other way round: measured from
 * the model's start, and with the forces in its axes. Axis 1 turns round while axis 2 stays (+Z for a horizontal frame),
 * so axis 3 turns round too: P, V3, T and M3 keep their sign, V2 and M2 change it (dM3/ds = -V2 holds either way).
 */
export function stationsAsDrawn(rows: FrameStation[]): void {
  const length = Math.max(...rows.map((row) => row.station));
  const elementLength = new Map<string, number>();
  for (const row of rows) elementLength.set(row.element, Math.max(elementLength.get(row.element) ?? 0, row.elementStation));
  for (const row of rows) {
    row.station = length - row.station; row.elementStation = elementLength.get(row.element)! - row.elementStation;
    row.v2 = -row.v2; row.m2 = -row.m2;
  }
}

/** Reads the already-selected static case; reuses responses used for the existing summary. */
export async function readEtabsDetailedResults(client: EtabsClient, model: SpatialStructuralModel, caseId: string,
  points: ReadonlyMap<string, string>, frames: ReadonlyMap<string, string>,
  jointCache: Map<string, cAnalysisResultsJointDisplResult>, frameCache: Map<string, cAnalysisResultsFrameForceResult>,
  base: cAnalysisResultsBaseReactResult, baseIndex: number, reversed: ReadonlySet<string> = new Set()): Promise<DetailedAnalysisResults> {
  const result: DetailedAnalysisResults = { nodes: [], frameStations: [], supportReactions: [], drifts: [], storySections: [],
    baseReaction: { fx: base.fX[baseIndex]!, fy: base.fY[baseIndex]!, fz: base.fZ[baseIndex]!,
      mx: base.mX[baseIndex]!, my: base.paramMy[baseIndex]!, mz: base.mZ[baseIndex]! },
    baseReactionPoint: { x: base.gX, y: base.gY, z: base.gZ } };
  const fixed = new Set(model.fixedNodeIds);
  for (const node of model.nodes) {
    const name = points.get(node.id);
    if (!name) continue; // End-offset mode has no explicit solera-face nodes.
    const row = { nodeId: node.id, etabsName: name, levelId: node.levelId, wallId: node.wallId ?? '', role: node.role,
      x: node.x, y: node.y, z: node.z, ux: 0, uy: 0, uz: 0, rx: 0, ry: 0, rz: 0 };
    if (!fixed.has(node.id)) {
      const response = jointCache.get(node.id) ?? await client.analysisResults.jointDispl(name, eItemTypeElm.ObjectElm);
      const index = response.loadCase.indexOf(caseId);
      if (index < 0) throw new Error(`No displacement result for ${caseId}/${node.id}.`);
      Object.assign(row, { ux: response.u1[index], uy: response.u2[index], uz: response.u3[index],
        rx: response.r1[index], ry: response.r2[index], rz: response.r3[index] });
    }
    result.nodes.push(row);
    if (fixed.has(node.id)) {
      const reaction = await client.analysisResults.jointReact(name, eItemTypeElm.ObjectElm);
      const i = reaction.loadCase.indexOf(caseId);
      if (i < 0) throw new Error(`No support reaction for ${caseId}/${node.id}.`);
      result.supportReactions.push({ nodeId: node.id, etabsName: name, wallId: node.wallId ?? '', x: node.x, y: node.y, z: node.z,
        fx: reaction.f1[i]!, fy: reaction.f2[i]!, fz: reaction.f3[i]!, mx: reaction.m1[i]!, my: reaction.m2[i]!, mz: reaction.m3[i]! });
    }
  }
  const metadata = new Map<string, Pick<FrameStation, 'kind' | 'levelId' | 'wallId'>>([
    ...model.wallPiers.map(frame => [frame.id, { kind: 'wall' as const, levelId: frame.levelId, wallId: frame.wallId }] as const),
    ...model.lintels.flatMap(lintelPieces).map(frame => [frame.id, { kind: frame.role === 'sill' ? 'sill' as const : 'lintel' as const, levelId: frame.levelId, wallId: '' }] as const),
    ...(model.sillFrames ?? []).map(frame => [frame.id, { kind: frame.role === 'wall-continuation' ? 'wall' as const : 'sill' as const,
      levelId: frame.levelId, wallId: frame.wallId ?? '' }] as const),
    ...model.rigidArms.map(frame => [frame.id, { kind: 'solera' as const, levelId: frame.levelId, wallId: frame.wallId }] as const),
  ]);
  for (const [id, name] of frames) {
    const response = frameCache.get(id) ?? await client.analysisResults.frameForce(name, eItemTypeElm.ObjectElm);
    const indices = response.loadCase.flatMap((value, i) => value === caseId ? [i] : []);
    if (!indices.length) throw new Error(`No frame stations for ${caseId}/${id}.`);
    const info = metadata.get(id)!;
    const rows = indices.map(i => ({ ...info, frameId: id, etabsName: name, element: response.elm[i]!,
      station: response.objSta[i]!, elementStation: response.elmSta[i]!, stepType: response.stepType[i]!, step: response.stepNum[i]!,
      p: response.p[i]!, v2: response.v2[i]!, v3: response.v3[i]!, t: response.t[i]!, m2: response.m2[i]!, m3: response.m3[i]! }));
    if (reversed.has(id)) stationsAsDrawn(rows);
    rows.sort((a, b) => a.station - b.station || a.element.localeCompare(b.element));
    if (info.kind === 'wall' && rows.at(-1)!.station <= rows[0]!.station) throw new Error(`Wall ${id} has no distinct base/head stations.`);
    result.frameStations.push(...rows);
  }
  const nodes = new Map(result.nodes.map(node => [node.nodeId, node]));
  const cuts = new Map<string, { levelId: string; z: number } & SixForces>();
  const addVerticalCut = (levelId: string, lower: { x: number; y: number; z: number }, force: FrameStation) => {
    const cut = cuts.get(levelId) ?? { levelId, z: lower.z, fx: 0, fy: 0, fz: 0, mx: 0, my: 0, mz: 0 };
    cut.fx += force.v2; cut.fy += force.v3; cut.fz += force.p;
    cut.mx += force.m2 + lower.y * force.p;
    cut.my += force.m3 - lower.x * force.p;
    cut.mz += force.t + lower.x * force.v3 - lower.y * force.v2;
    cuts.set(levelId, cut);
  };
  for (const wall of model.wallPiers) {
    const lower = nodes.get(wall.startNodeId)!;
    const upper = nodes.get(wall.storyEndNodeId ?? wall.endNodeId)!;
    const height = upper.z - lower.z;
    result.drifts.push({ wallId: wall.wallId, levelId: wall.levelId, height,
      deltaX: upper.ux - lower.ux, deltaY: upper.uy - lower.uy,
      driftX: (upper.ux - lower.ux) / height, driftY: (upper.uy - lower.uy) / height });
    const force = result.frameStations.find(row => row.frameId === wall.id)!;
    if (Math.abs(force.station) > 1e-6) throw new Error(`Wall ${wall.id} has no base station for a story cut.`);
    // Vertical piers use default local 1=+Z, 2=+X, 3=+Y. Sum signed section forces,
    // including axial/shear lever arms, about (global X=0,Y=0,Z=cut elevation).
    addVerticalCut(wall.levelId, lower, force);
  }
  for (const frame of model.sillFrames?.filter(frame => frame.role === 'sill') ?? []) {
    const lower = nodes.get(frame.startNodeId)!;
    const cut = cuts.get(frame.levelId);
    if (!cut || Math.abs(cut.z - lower.z) > 1e-6) continue;
    const force = result.frameStations.find(row => row.frameId === frame.id && Math.abs(row.station) < 1e-6);
    if (!force) throw new Error(`Alfeizar ${frame.id} has no base station for a story cut.`);
    addVerticalCut(frame.levelId, lower, force);
  }
  result.storySections = [...cuts.values()];
  validateNumbers(result);
  return result;
}

function validateNumbers(value: unknown): void {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('ETABS returned a non-finite detailed result.');
  if (value === undefined) throw new Error('ETABS returned an incomplete detailed result.');
  if (value && typeof value === 'object') for (const item of Object.values(value)) validateNumbers(item);
}
