import { Polygon, PolygonOps } from '@app-alba/analysis-core';
import { horizontalFrameSection, lintelParts } from '../geometry/LintelSlabSection.js';
import type { SpatialFrameSection, SpatialLintelInput, SpatialSillFrame, SpatialStructuralModel, SpatialWideColumnAnalysisInput, WideColumnSection } from '../domain/types.js';

/** Upper sills belong to the floor BELOW their window, not to the roof above it. */
export function withSillCouplings(input: SpatialWideColumnAnalysisInput): SpatialWideColumnAnalysisInput {
  if (!input.sills?.length) return input;
  const levels = [...input.levels].sort((a, b) => a.elevation - b.elevation);
  const lintels: SpatialLintelInput[] = [...input.lintels ?? []];
  const occupied = new Set<string>();
  for (const sill of input.sills) {
    const index = levels.findIndex(level => level.id === sill.levelId);
    if (index < 0 || !(sill.height > 0) || !Number.isFinite(sill.height)) throw new Error(`Alfeizar ${sill.id}: nivel o altura invalida.`);
    const below = index === 0 ? input.baseElevation ?? 0 : levels[index - 1]!.elevation;
    const available = levels[index]!.wallHeight ?? levels[index]!.elevation - below - (input.slabThickness ?? 0);
    if (!(sill.height < available)) throw new Error(`Alfeizar ${sill.id}: la altura debe ser menor que la altura del muro.`);
    if (!(sill.width > 0) || !Number.isFinite(sill.width) || sill.wallAId === sill.wallBId
      || ![sill.wallAId, sill.wallBId].every(id => input.walls.some(wall => wall.id === id))) throw new Error(`Alfeizar ${sill.id}: espesor o muros invalidos.`);
    const key = `${sill.levelId}|${[sill.wallAId, sill.wallBId].sort().join('|')}`;
    if (occupied.has(key)) throw new Error(`Alfeizares superpuestos: ${sill.id}.`);
    occupied.add(key);
    if (index === 0) continue;
    const floor = levels[index - 1]!;
    const matches = lintels.filter(lintel => lintel.levelId === floor.id && lintel.direction === sill.direction
      && [lintel.wallAId, lintel.wallBId].sort().join('|') === [sill.wallAId, sill.wallBId].sort().join('|'));
    if (matches.length > 1) throw new Error(`Alfeizar ${sill.id}: hay varios dinteles en el mismo tramo del piso inferior.`);
    const existing = matches[0];
    const concrete = existing?.material ?? input.solera?.material;
    const slabThickness = input.slabThickness;
    if (!concrete || !(slabThickness! > 0)) throw new Error('El modelo de alfeizares superiores requiere solera y espesor de losa.');
    const width = existing?.width ?? input.solera?.width ?? sill.width;
    const depth = existing?.depth ?? input.solera?.depthsByLevel?.[floor.id] ?? input.solera?.depth ?? slabThickness!;
    if (depth < slabThickness! - 1e-8) throw new Error(`Alfeizar ${sill.id}: el peralte de la viga del piso debe cubrir el espesor de losa.`);
    const n = concrete.elasticModulus / sill.material.elasticModulus;
    // The beam of the floor below with the slab that collaborates with it, as a lintel takes it, in masonry: n times as wide.
    const beam = lintelParts(width, depth, existing?.slab ?? sill.slab, sill.id).map((part) => part.map(({ x, y }) => ({ x: n * x, y })));
    const rings = PolygonOps.unionAll([rectangle(sill.width, 0, sill.height), ...beam]);
    if (rings.length !== 1) throw new Error(`Alfeizar ${sill.id}: seccion equivalente discontinua.`);
    const equivalentSection = horizontalFrameSection(rings[0]!, `Alfeizar ${sill.id}`);
    const replacement: SpatialLintelInput = { ...(existing ?? sill), id: sill.id, levelId: floor.id,
      // General section dimensions describe the masonry body, not the fictitious transformed flange.
      width: sill.width, depth: depth + sill.height, material: sill.material, role: 'sill', equivalentSection,
      displayBottomOffset: -depth };
    if (existing) lintels.splice(lintels.indexOf(existing), 1, replacement);
    else lintels.push(replacement);
  }
  return { ...input, lintels };
}

/** Lower sill: short vertical wide column; hinges ONLY at the two jamb/sill interfaces. */
export function addSillFrames(model: SpatialStructuralModel, input: SpatialWideColumnAnalysisInput): SpatialStructuralModel {
  if (!input.sills?.length) return model;
  const levels = [...input.levels].sort((a, b) => a.elevation - b.elevation);
  const first = levels[0]!;
  const nodes = [...model.nodes], piers = [...model.wallPiers], fixed = [...model.fixedNodeIds];
  const frames: SpatialSillFrame[] = [];
  const splitNodes = new Map<string, string>();
  const ratio = input.outOfPlaneStiffnessRatio ?? 1e-8;
  const multiplier = input.solera?.stiffnessFactor ?? input.rigidArmStiffnessFactor ?? 1e4;
  const tolerance = input.geometryTolerance ?? 1e-8;
  const node = (id: string, p: { x: number; y: number }, z: number, levelId = first.id) => {
    nodes.push({ id, x: p.x, y: p.y, z, role: 'sill', levelId }); return id;
  };
  for (const sill of input.sills.filter(sill => sill.levelId === first.id)) {
    const a = sill.startFace!, b = sill.endFace!;
    if (!a || !b) throw new Error(`Alfeizar ${sill.id}: faltan sus caras fisicas.`);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > tolerance)) throw new Error(`Alfeizar ${sill.id}: longitud nula.`);
    const z = model.baseElevation + sill.height;
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const base = node(`SILL:${sill.id}:BASE`, center, model.baseElevation);
    const top = node(`SILL:${sill.id}:TOP`, center, z);
    fixed.push(base);
    const p = new Polygon(rectangle(sill.width, 0, length));
    const core: SpatialFrameSection = { area: p.A(), as2: p.A() * p.ky() * (sill.direction === 'x' ? 1 : ratio),
      as3: p.A() * p.ky() * (sill.direction === 'y' ? 1 : ratio),
      i33: p.Ix() * (sill.direction === 'x' ? 1 : ratio), i22: p.Ix() * (sill.direction === 'y' ? 1 : ratio),
      torsion: Math.max(p.Ix() * ratio, 1e-14) };
    frames.push({ id: `SILL:${sill.id}`, role: 'sill', levelId: first.id, startNodeId: base, endNodeId: top,
      material: sill.material, direction: sill.direction, width: sill.width, depth: length, section: core });
    for (const [wallId, face, side] of [[sill.wallAId, a, 'A'], [sill.wallBId, b, 'B']] as const) {
      let contact = splitNodes.get(wallId);
      if (!contact) {
        const index = piers.findIndex(pier => pier.wallId === wallId && pier.levelId === first.id);
        const pier = piers[index];
        if (!pier) throw new Error(`Alfeizar ${sill.id}: muro ${wallId} no encontrado.`);
        const oldTop = nodes.find(n => n.id === pier.endNodeId)!;
        contact = node(`SILL:CONTACT:${wallId}`, oldTop, z);
        const section = wallFrameSection(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio);
        frames.push({ id: `${pier.id}:CONTINUATION`, role: 'wall-continuation', wallId, levelId: first.id,
          startNodeId: contact, endNodeId: pier.endNodeId, material: pier.section.material, direction: pier.direction,
          width: pier.section.displayThickness, depth: pier.section.displayLength, section, wallSection: pier.section });
        piers[index] = { ...pier, endNodeId: contact, storyEndNodeId: pier.endNodeId };
        splitNodes.set(wallId, contact);
      }
      const wallPoint = nodes.find(n => n.id === contact)!;
      const faceNode = Math.hypot(face.x - wallPoint.x, face.y - wallPoint.y) > tolerance
        ? node(`SILL:${sill.id}:FACE:${side}`, face, z) : contact;
      const linkSection = horizontalFrameSection(rectangle(sill.width, 0, input.solera?.depth ?? input.slabThickness ?? sill.width), `Alfeizar ${sill.id}`);
      const link = (id: string, start: string, end: string, hinge: boolean) => frames.push({ id, role: 'sill-link',
        levelId: first.id, startNodeId: start, endNodeId: end, material: sill.material, width: sill.width,
          depth: input.solera?.depth ?? input.slabThickness ?? sill.width, direction: sill.direction, section: linkSection,
        stiffnessFactor: multiplier, releaseStart: hinge });
      if (faceNode !== contact) link(`SILL:${sill.id}:JAMB:${side}`, contact, faceNode, false);
      link(`SILL:${sill.id}:LINK:${side}`, faceNode, top, true);
    }
  }
  // Taveras (2008), WWW-FR4 and section 5.2: the wall portion inside an upper pretil is rigid too.
  // Keep the original pier id at the story base so exported base forces retain their meaning.
  const upperZones = new Map<string, { wallId: string; levelId: string; height: number }>();
  for (const sill of input.sills.filter(sill => sill.levelId !== first.id)) {
    for (const wallId of [sill.wallAId, sill.wallBId]) {
      const key = `${sill.levelId}|${wallId}`;
      const previous = upperZones.get(key);
      upperZones.set(key, { wallId, levelId: sill.levelId, height: Math.max(previous?.height ?? 0, sill.height) });
    }
  }
  for (const { wallId, levelId, height } of upperZones.values()) {
    const index = piers.findIndex(pier => pier.wallId === wallId && pier.levelId === levelId);
    const pier = piers[index];
    if (!pier) throw new Error(`Alfeizar: muro ${wallId}, nivel ${levelId} no encontrado.`);
    const start = nodes.find(n => n.id === pier.startNodeId)!;
    const end = nodes.find(n => n.id === pier.endNodeId)!;
    const contact = node(`SILL:ZONE:${pier.id}`, start, start.z + height, levelId);
    if (!(start.z + height < end.z - tolerance)) throw new Error(`Alfeizar: zona rigida excede el muro ${pier.id}.`);
    frames.push({ id: `${pier.id}:CONTINUATION`, role: 'wall-continuation', wallId, levelId,
      startNodeId: contact, endNodeId: pier.endNodeId, material: pier.section.material, direction: pier.direction,
      width: pier.section.displayThickness, depth: pier.section.displayLength,
      section: wallFrameSection(pier.section, pier.direction, pier.outOfPlaneStiffnessRatio), wallSection: pier.section });
    piers[index] = { ...pier, endNodeId: contact, storyEndNodeId: pier.endNodeId, stiffnessFactor: multiplier };
  }
  return { ...model, nodes, wallPiers: piers, fixedNodeIds: fixed, sillFrames: frames };
}

export function wallFrameSection(s: WideColumnSection, direction: 'x' | 'y', ratio: number): SpatialFrameSection {
  const shear = s.analysisShearArea ?? s.effectiveShearArea;
  const weakShear = s.analysisWeakAxis?.shearArea ?? shear * ratio;
  const weakInertia = s.analysisWeakAxis?.inertia ?? s.bendingInertia * ratio;
  return { area: s.area, as2: direction === 'x' ? shear : weakShear, as3: direction === 'y' ? shear : weakShear,
    i22: direction === 'y' ? s.bendingInertia : weakInertia, i33: direction === 'x' ? s.bendingInertia : weakInertia,
    torsion: s.analysisTorsion ?? Math.max(s.bendingInertia * ratio, 1e-14) };
}
function rectangle(width: number, bottom: number, top: number) {
  return [{ x: -width / 2, y: bottom }, { x: width / 2, y: bottom }, { x: width / 2, y: top }, { x: -width / 2, y: top }];
}

