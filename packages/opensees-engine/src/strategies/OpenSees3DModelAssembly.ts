import type { OpenSeesNativeSession } from 'opensees-ts';
import { rectangleTorsionConstant } from '@app-alba/structural-core/geometry/RectangleTorsion';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import { TORSION_FREE_FACTOR, type AnalysisDirection, type SpatialSillFrame, type SpatialStructuralModel, type SpatialWallPierElement } from '@app-alba/structural-core/domain/types';

export interface OpenSees3DStaticArtifact {
  caseId: string;
  nodeTags: ReadonlyMap<string, number>;
  /** The bars: piers, arms, lintels, sills and frames. */
  elementTags: ReadonlyMap<string, number>;
  /** The walls' shells, where the walls are shells. */
  panelTags: ReadonlyMap<string, number>;
}

/** In-plane shear and moment of a wall in the local forces of its element. */
export function wallForceIndices(direction: AnalysisDirection): { shear: number; moment: number } {
  return direction === 'x' ? { shear: 2, moment: 4 } : { shear: 1, moment: 5 };
}

export function buildArtifact(model: SpatialStructuralModel, caseId: string): OpenSees3DStaticArtifact {
  if (!model.loadCaseIds.includes(caseId)) throw new Error(`Unknown load case ${caseId}.`);
  const nodeTags = new Map(model.nodes.map((node, index) => [node.id, index + 1]));
  const elementTags = new Map<string, number>();
  let nextElementTag = 1;
  for (const pier of model.wallPiers) elementTags.set(pier.id, nextElementTag++);
  for (const arm of model.rigidArms) elementTags.set(arm.id, nextElementTag++);
  const lintels = model.lintels.flatMap(lintelPieces);
  for (const lintel of lintels) elementTags.set(lintel.id, nextElementTag++);
  for (const frame of model.sillFrames ?? []) elementTags.set(frame.id, nextElementTag++);
  for (const frame of model.frames ?? []) elementTags.set(frame.id, nextElementTag++);
  const expectedElements = model.wallPiers.length + model.rigidArms.length + lintels.length + (model.sillFrames?.length ?? 0) + (model.frames?.length ?? 0);
  if (elementTags.size !== expectedElements) {
    throw new Error(`OpenSees element coverage mismatch: expected ${expectedElements}, mapped ${elementTags.size}. Check duplicate element ids.`);
  }
  const panels = model.shells?.panels ?? [], panelTags = new Map(panels.map((panel, index) => [panel.id, nextElementTag + index]));
  if (panelTags.size !== panels.length) throw new Error('OpenSees: hay paneles con el mismo id.');
  return { caseId, nodeTags, elementTags, panelTags };
}

/** The elastic properties of a wall pier in OpenSees' local axes: its strong and weak axes by its direction. */
export function pierProperties(pier: SpatialWallPierElement) {
  const ratio = pier.outOfPlaneStiffnessRatio, factor = pier.stiffnessFactor ?? 1;
  const inPlaneI = pier.section.bendingInertia;
  const inPlaneAv = pier.section.analysisShearArea ?? pier.section.effectiveShearArea;
  const weakI = pier.section.analysisWeakAxis?.inertia ?? inPlaneI * ratio;
  const weakAv = pier.section.analysisWeakAxis?.shearArea ?? inPlaneAv * ratio;
  return {
    E: pier.section.material.elasticModulus * factor, G: pier.section.material.shearModulus * factor,
    area: pier.section.area, torsion: pier.section.analysisTorsion ?? Math.max(inPlaneI * ratio, 1e-14),
    iy: pier.direction === 'x' ? inPlaneI : weakI, iz: pier.direction === 'y' ? inPlaneI : weakI,
    avy: pier.direction === 'y' ? inPlaneAv : weakAv, avz: pier.direction === 'x' ? inPlaneAv : weakAv,
    inPlaneI, inPlaneAv, weakAv,
  };
}

/** How a wall pier enters OpenSees, between the tags of its nodes, in the vertical transformation 1. */
export type PierElement = (ops: OpenSeesNativeSession['ops'], pier: SpatialWallPierElement, tag: number, start: number, end: number) => void;

/** A bar of the sills in another form than the elastic one, in the transformation given: true if it built it. */
export type SillElement = (ops: OpenSeesNativeSession['ops'], frame: SpatialSillFrame, tag: number, start: number, end: number, transform: number) => boolean;

/** A wall pier as the linear analyses take it: an elastic Timoshenko column, flexure and shear. */
export const elasticPier: PierElement = (ops, pier, tag, start, end) => {
  const p = pierProperties(pier);
  ops.element('ElasticTimoshenkoBeam', tag, [start, end], p.E, p.G, p.area, p.torsion, p.iy, p.iz, p.avy, p.avz, 1);
};

export function assembleCase(
  session: OpenSeesNativeSession,
  model: SpatialStructuralModel,
  artifact: OpenSees3DStaticArtifact,
  includeCaseLoads=true,
  pierElement: PierElement = elasticPier,
  sillElement?: SillElement,
): void {
  const ops = session.ops;
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  let nextTransformTag = 2;
  const release = endReleases(ops, model, artifact);

  ops.wipe();
  ops.model('basic', '-ndm', 3, '-ndf', 6);
  ops.nodes(model.nodes.map((node) => [artifact.nodeTags.get(node.id)!, node.x, node.y, node.z]));
  for (const nodeId of model.fixedNodeIds) ops.fix(artifact.nodeTags.get(nodeId)!, 1, 1, 1, 1, 1, 1);
  for (const floor of model.floorConstraints) ops.fix(artifact.nodeTags.get(floor.masterNodeId)!, 0, 0, 1, 1, 1, 0);
  ops.geomTransf('Linear', 1, [1, 0, 0]);

  for (const pier of model.wallPiers) {
    pierElement(ops, pier, artifact.elementTags.get(pier.id)!, artifact.nodeTags.get(pier.startNodeId)!, artifact.nodeTags.get(pier.endNodeId)!);
  }

  for (const arm of model.rigidArms) {
    const transformTag = nextTransformTag++;
    const vector = horizontalOrientation(nodes.get(arm.centerNodeId)!, nodes.get(arm.faceNodeId)!);
    ops.geomTransf('Linear', transformTag, vector);
    // A rectangle, as ETABS defines it, every property times the stiffness factor as its modifiers do.
    const p = rectangularSection(arm.width, arm.depth), k = arm.stiffnessFactor;
    ops.element('ElasticTimoshenkoBeam', artifact.elementTags.get(arm.id)!,
      [artifact.nodeTags.get(arm.centerNodeId)!, artifact.nodeTags.get(arm.faceNodeId)!],
      arm.material.elasticModulus, arm.material.shearModulus, p.area * k, p.torsion * (arm.torsionFree ? TORSION_FREE_FACTOR : k), p.iy * k, p.iz * k, p.shearArea * k, p.shearArea * k, transformTag);
  }

  // A lintel something rests on, in pieces between its nodes, all of them oriented as the whole of it.
  const whole = new Map(model.lintels.map((lintel) => [lintel.id, lintel]));
  for (const lintel of model.lintels.flatMap(lintelPieces)) {
    const transformTag = nextTransformTag++, parent = whole.get(lintel.parentId)!;
    const vector = horizontalOrientation(nodes.get(parent.startNodeId)!, nodes.get(parent.endNodeId)!);
    ops.geomTransf('Linear', transformTag, vector);
    // A sill's section, or a lintel's with its collaborating slab: local 2 vertical, so I22 about it and I33 in its plane.
    // Through the releases as any lintel, so that a hinged one keeps its hinge.
    if (lintel.equivalentSection) {
      const p = lintel.equivalentSection;
      release.frame(artifact.elementTags.get(lintel.id)!, lintel.startNodeId, lintel.endNodeId, lintel.releases.inPlaneMomentStart, lintel.releases.inPlaneMomentEnd, transformTag,
        { E: lintel.material.elasticModulus, G: lintel.material.shearModulus, area: p.area, torsion: p.torsion, iy: p.i22, iz: p.i33, avy: p.as2, avz: p.as3 });
      continue;
    }
    const p = rectangularSection(lintel.width, lintel.depth);
    release.frame(artifact.elementTags.get(lintel.id)!, lintel.startNodeId, lintel.endNodeId, lintel.releases.inPlaneMomentStart, lintel.releases.inPlaneMomentEnd, transformTag,
      { E: lintel.material.elasticModulus, G: lintel.material.shearModulus, area: lintel.area, torsion: p.torsion, iy: p.iy, iz: lintel.bendingInertia, avy: p.shearArea, avz: p.shearArea });
  }

  for (const frame of model.sillFrames ?? []) {
    const start = nodes.get(frame.startNodeId)!, end = nodes.get(frame.endNodeId)!;
    const vertical = Math.hypot(end.x - start.x, end.y - start.y) < 1e-8;
    const transform = nextTransformTag++;
    ops.geomTransf('Linear', transform, vertical ? [1, 0, 0] : horizontalOrientation(start, end));
    if (sillElement?.(ops, frame, artifact.elementTags.get(frame.id)!, artifact.nodeTags.get(frame.startNodeId)!, artifact.nodeTags.get(frame.endNodeId)!, transform)) continue;
    const k = frame.stiffnessFactor ?? 1;
    // OpenSees has no CSI section modifiers: flatten them only at the solver boundary.
    const s = frame.section;
    const p = { area: s.area * k, as2: s.as2 * k, as3: s.as3 * k,
      i22: s.i22 * k, i33: s.i33 * k, torsion: s.torsion * k };
    const iy = vertical ? p.i33 : p.i22, iz = vertical ? p.i22 : p.i33;
    const avy = vertical ? p.as3 : p.as2, avz = vertical ? p.as2 : p.as3;
    if ((frame.releaseStart || frame.releaseEnd) && vertical) throw new Error(`${frame.id}: solo se liberan extremos de barras horizontales.`);
    release.frame(artifact.elementTags.get(frame.id)!, frame.startNodeId, frame.endNodeId, !!frame.releaseStart, !!frame.releaseEnd, transform,
      { E: frame.material.elasticModulus, G: frame.material.shearModulus, area: p.area, torsion: p.torsion, iy, iz, avy, avz });
  }

  for (const frame of model.frames ?? []) {
    const start = nodes.get(frame.startNodeId)!, end = nodes.get(frame.endNodeId)!;
    const vertical = Math.hypot(end.x - start.x, end.y - start.y) < 1e-9 * Math.max(1, Math.abs(end.z - start.z));
    const transform = nextTransformTag++;
    // A column's local z is its 2-axis in plan; a beam's or a brace's, horizontal across it, so its y is (nearly) vertical.
    const angle = frame.angle ?? 0;
    ops.geomTransf('Linear', transform, vertical ? [Math.cos(angle), Math.sin(angle), 0] : horizontalOrientation(start, end));
    const s = frame.section;
    // I33 bends across the 2-axis: about local y in a column (2 = z), about local z in a beam (2 = y).
    const [iy, iz, avy, avz] = vertical ? [s.i33, s.i22, s.as3, s.as2] : [s.i22, s.i33, s.as2, s.as3];
    const tag = artifact.elementTags.get(frame.id)!, ends = [artifact.nodeTags.get(frame.startNodeId)!, artifact.nodeTags.get(frame.endNodeId)!] as const;
    if (frame.pinned) {
      // An axial bar: both bending moments released at both ends.
      ops.element('elasticBeamColumn', tag, ends[0], ends[1], s.area, frame.material.elasticModulus, frame.material.shearModulus, s.torsion, iy, iz, transform,
        ['-releasez', 3, '-releasey', 3] as unknown as ['-releasez', 3]);
    } else ops.element('ElasticTimoshenkoBeam', tag, [ends[0], ends[1]], frame.material.elasticModulus, frame.material.shearModulus, s.area, s.torsion, iy, iz, avy, avz, transform);
  }

  shellPanels(ops, model, artifact);

  for (const floor of model.floorConstraints) {
    const master = artifact.nodeTags.get(floor.masterNodeId)!;
    ops.rigidDiaphragm(3, master, floor.constrainedNodeIds.map(id => artifact.nodeTags.get(id)!));
    // Diaphragm DOFs ux, uy, rz carry the floor mass; static cases are unaffected.
    if (floor.mass) ops.mass(master, floor.mass.translational, floor.mass.translational, 0, 0, 0, floor.mass.rotational);
  }
  if(includeCaseLoads){
  ops.timeSeries('Linear', 1);
  ops.pattern('Plain', 1, 1);
  ops.loads(model.loads
    .filter(item => item.caseId === artifact.caseId)
    .map(load => [artifact.nodeTags.get(load.nodeId)!, load.fx, load.fy, 0, 0, 0, load.mz]));
  }
  // A mesh of shells under a diaphragm that ties every node of each floor has no narrow band: a sparse solver for it.
  if (model.shells) ops.system('UmfPack'); else ops.system('BandGen');
  ops.numberer('RCM');
  ops.constraints('Transformation');
  ops.integrator('LoadControl', 1);
  ops.algorithm('Linear');
  ops.analysis('Static');
}

/**
 * The walls' shells: ASDShellQ4, whose drilling rotation takes the lintels' moments, on an elastic membrane and plate
 * section of each thickness and material. Its Poisson's ratio is the one its E and G give, so that the shells shear as
 * the equivalent piers do.
 */
function shellPanels(ops: OpenSeesNativeSession['ops'], model: SpatialStructuralModel, artifact: OpenSees3DStaticArtifact): void {
  const sections = new Map<string, number>();
  for (const panel of model.shells?.panels ?? []) {
    const { elasticModulus: E, shearModulus: G } = panel.material, key = `${E}|${G}|${panel.thickness}`;
    let tag = sections.get(key);
    if (tag === undefined) {
      const nu = E / (2 * G) - 1;
      if (!(nu >= 0 && nu < 0.5)) throw new Error(`Panel ${panel.id}: E y G no dan un coeficiente de Poisson entre 0 y 0.5.`);
      tag = sections.size + 1;
      ops.section('ElasticMembranePlateSection', tag, E, nu, panel.thickness, 0);
      sections.set(key, tag);
    }
    asdShellQ4(ops, artifact.panelTags.get(panel.id)!, panel.nodeIds.map((id) => artifact.nodeTags.get(id)!), tag);
  }
}

/**
 * element('ASDShellQ4', tag, *nodes, secTag): the native OpenSees 3.8 of opensees-ts builds it, but its types do not
 * list it yet. Its arguments are ShellMITC4's, so it goes through that signature, here only.
 */
function asdShellQ4(ops: OpenSeesNativeSession['ops'], tag: number, nodes: readonly number[], section: number): void {
  ops.element('ASDShellQ4' as 'ShellMITC4', tag, nodes, section);
}

/** A solid rectangle: area, inertias about the local y (width) and z (depth) axes, torsion and the 5/6 shear area. */
function rectangularSection(width: number, depth: number) {
  const area = width * depth;
  return { area, iy: depth * width ** 3 / 12, iz: width * depth ** 3 / 12, torsion: Math.max(rectangleTorsionConstant(width, depth), 1e-14), shearArea: area * 5 / 6 };
}

interface FrameProperties { E: number; G: number; area: number; torsion: number; iy: number; iz: number; avy: number; avz: number }

/**
 * How far, in radians, a released bar may turn from X or Y and still be taken along it: what a drawing leaves when an
 * end is a hundredth of a millimetre off. The moment freed is then about the global axis, an error of that same order.
 */
const RELEASE_ALIGNMENT = 1e-3;

/**
 * Timoshenko bars with their in-plane moment released at an end, as ETABS releases M3. ElasticTimoshenkoBeam has no
 * releases, so the bar is joined at that end to a node of its own, tied to the real one by equalDOF in every degree
 * of freedom but the released rotation: exact, with no spring stiffness to choose.
 * OpenSees cannot chain that tie to a node already tied to a diaphragm or a support. There, and only there, the end
 * keeps the classic released elasticBeamColumn: a bar released at both ends carries no in-plane shear, so it has no
 * shear deformation to lose.
 */
function endReleases(ops: OpenSeesNativeSession['ops'], model: SpatialStructuralModel, artifact: OpenSees3DStaticArtifact) {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const tied = new Set([...model.fixedNodeIds, ...model.floorConstraints.flatMap(floor => [floor.masterNodeId, ...floor.constrainedNodeIds])]);
  let nextTag = Math.max(0, ...artifact.nodeTags.values()) + 1;
  const tagOf = (id: string) => artifact.nodeTags.get(id)!;
  /** The global rotation the in-plane moment of a horizontal bar turns about: Y for a bar along X, X for one along Y. */
  const releasedRotation = (startId: string, endId: string): 4 | 5 => {
    const a = nodes.get(startId)!, b = nodes.get(endId)!, dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), along = Math.max(dx, dy);
    const off = (deviation: number) => Math.atan2(deviation, along) > RELEASE_ALIGNMENT;
    if (!(along > 0) || off(Math.abs(b.z - a.z)) || off(Math.min(dx, dy))) throw new Error(`Barra ${startId}–${endId}: solo se liberan barras horizontales en X o en Y.`);
    return dx > dy ? 5 : 4;
  };
  const freed = (id: string, rotation: 4 | 5) => {
    const node = nodes.get(id)!, tag = nextTag++;
    ops.nodes([[tag, node.x, node.y, node.z]]);
    ops.equalDOF(tagOf(id), tag, [1, 2, 3, 4, 5, 6].filter(dof => dof !== rotation));
    return tag;
  };
  return {
    frame(element: number, startId: string, endId: string, releaseStart: boolean, releaseEnd: boolean, transform: number, p: FrameProperties) {
      const rotation = releaseStart || releaseEnd ? releasedRotation(startId, endId) : undefined;
      if ((releaseStart && tied.has(startId)) || (releaseEnd && tied.has(endId))) {
        ops.element('elasticBeamColumn', element, tagOf(startId), tagOf(endId), p.area, p.E, p.G, p.torsion, p.iy, p.iz, transform,
          ['-releasez', ((releaseStart ? 1 : 0) + (releaseEnd ? 2 : 0)) as 0 | 1 | 2 | 3]);
        return;
      }
      const start = releaseStart ? freed(startId, rotation!) : tagOf(startId), end = releaseEnd ? freed(endId, rotation!) : tagOf(endId);
      ops.element('ElasticTimoshenkoBeam', element, [start, end], p.E, p.G, p.area, p.torsion, p.iy, p.iz, p.avy, p.avz, transform);
    },
  };
}


function horizontalOrientation(start: { x: number; y: number }, end: { x: number; y: number }): [number, number, number] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) throw new Error('Horizontal frame element has coincident endpoints.');
  return [dy / length, -dx / length, 0];
}
