import type { ElasticMaterial, SpatialFrameMember, SpatialLintelFrameElement, SpatialStructuralModel } from '@app-alba/structural-core/domain/types';

export interface EtabsNamingOptions {
  materials?: { masonry?: string; concrete?: string };
  sections?: {
    /** Exact section names by original wall tag. */
    walls?: Readonly<Record<string, string>>;
    /** Optional prefix for walls without an exact name. Omit to use the original tag unchanged. */
    wallPrefix?: string;
    /** Exact name of the first distinct section; further variants use _2, _3, etc. */
    lintels?: string;
    soleras?: string;
    sills?: string;
  };
}
export interface EtabsPropertyNames {
  materials: Map<string, string>; walls: Map<string, string>; lintels: Map<string, string>; soleras: Map<string, string>; sills: Map<string, string>;
  /** The walls' shells, by material and thickness; the columns at their edges, by section. */
  shells: Map<string, string>; columns: Map<string, string>;
}

/** Every material of the model by what it is for: the walls' masonry, and the concrete of lintels, soleras and edge columns. */
export function modelMaterials(model: SpatialStructuralModel, includeArms: boolean): { role: 'wall' | 'lintel' | 'solera'; material: ElasticMaterial }[] {
  return [
    ...model.wallPiers.map(pier => ({ role: 'wall' as const, material: pier.section.material })),
    ...(model.shells?.panels ?? []).map(panel => ({ role: 'wall' as const, material: panel.material })),
    ...model.lintels.map(frame => ({ role: frame.role === 'sill' ? 'wall' as const : 'lintel' as const, material: frame.material })),
    ...(model.sillFrames ?? []).map(frame => ({ role: 'wall' as const, material: frame.material })),
    ...(model.shells ? model.frames ?? [] : []).map(frame => ({ role: 'lintel' as const, material: frame.material })),
    ...(includeArms ? model.rigidArms.map(frame => ({ role: 'solera' as const, material: frame.material })) : []),
  ];
}
export const shellPropertyKey = (panel: { material: ElasticMaterial; thickness: number }) => `${materialKey(panel.material)}|${panel.thickness}`;
export const columnSectionKey = (frame: { material: ElasticMaterial; section: object }) => `${materialKey(frame.material)}|${JSON.stringify(frame.section)}`;
/**
 * The frame members a CSI model is given: in a model of shells, all of them (the columns at the walls' edges); in one of
 * piers, the stairs alone, their bars and the links they rest on their walls by. Columns, beams and braces of frames
 * are not exported to a model of piers yet.
 */
export function csiFrameMembers(model: SpatialStructuralModel): readonly SpatialFrameMember[] {
  if (model.shells) return model.frames ?? [];
  const stairs = new Set((model.frames ?? []).filter((frame) => frame.role === 'stair').map((frame) => frame.frameId));
  return (model.frames ?? []).filter((frame) => stairs.has(frame.frameId));
}
const FRAME_PREFIX = { stair: 'ESCALERA', 'rigid-link': 'ESCALERA_APOYO' } as const;

/** Resolve all names and detect collisions before NewBlank or any definition is sent to ETABS. */
export function planEtabsPropertyNames(model: SpatialStructuralModel, options: EtabsNamingOptions = {}, includeArms = true): EtabsPropertyNames {
  validateNames(options);
  const names: EtabsPropertyNames = { materials: new Map(), walls: new Map(), lintels: new Map(), soleras: new Map(), sills: new Map(), shells: new Map(), columns: new Map() };
  const claimed = { materials: new Set<string>(), sections: new Set<string>() };
  const claim = (namespace: 'materials' | 'sections', name: string): string => {
    validateNames(name);
    const key = name.toLocaleLowerCase();
    if (claimed[namespace].has(key)) throw new Error(`El nombre ETABS "${name}" se repite en ${namespace}. Configura nombres distintos.`);
    claimed[namespace].add(key);
    return name;
  };
  for (const item of modelMaterials(model, includeArms)) {
    const key = roleMaterialKey(item.role, item.material);
    if (names.materials.has(key)) continue;
    const family = item.role === 'wall' ? 'wall:' : 'concrete:';
    const index = [...names.materials.keys()].filter(value => value.startsWith(family)).length;
    const base = item.role === 'wall' ? options.materials?.masonry ?? 'ALBANILERIA' : options.materials?.concrete ?? 'CONCRETO';
    names.materials.set(key, claim('materials', index === 0 ? base : `${base}_${index + 1}`));
  }
  const wallIds = new Set(model.wallPiers.map(pier => pier.wallId));
  for (const id of Object.keys(options.sections?.walls ?? {})) {
    if (!wallIds.has(id)) throw new Error(`El tag "${id}" de names.sections.walls no existe en el modelo.`);
  }
  for (const id of wallIds) {
    const prefix = options.sections?.wallPrefix;
    names.walls.set(id, claim('sections', options.sections?.walls?.[id] ?? (prefix ? `${prefix}_${id}` : id)));
  }
  for (const frame of model.lintels) {
    const key = lintelSectionKey(frame);
    if (names.lintels.has(key)) continue;
    const index = names.lintels.size + 1;
    const base = frame.role === 'sill' ? options.sections?.sills : options.sections?.lintels;
    names.lintels.set(key, claim('sections', base ? index === 1 ? base : `${base}_${index}` : `${frame.role === 'sill' ? 'ALFEIZAR' : 'DINTEL'}_${index}`));
  }
  for (const frame of includeArms ? model.rigidArms : []) {
    const key = armSectionKey(frame);
    if (names.soleras.has(key)) continue;
    const index = names.soleras.size + 1;
    const base = options.sections?.soleras;
    names.soleras.set(key, claim('sections', base ? index === 1 ? base : `${base}_${index}` : `SOLERA_${index}`));
  }
  for (const panel of model.shells?.panels ?? []) {
    const key = shellPropertyKey(panel);
    if (!names.shells.has(key)) names.shells.set(key, claim('sections', `MURO_${Math.round(panel.thickness * 1000)}MM${names.shells.size ? `_${names.shells.size + 1}` : ''}`));
  }
  for (const frame of csiFrameMembers(model)) {
    const key = columnSectionKey(frame), prefix = model.shells ? 'COLUMNA' : FRAME_PREFIX[frame.role as keyof typeof FRAME_PREFIX] ?? 'COLUMNA';
    if (!names.columns.has(key)) names.columns.set(key, claim('sections', `${prefix}_${names.columns.size + 1}`));
  }
  const sillSections = new Map<string, string>();
  const sillCounts = { LOWER: 0, RIGID: 0 };
  for (const frame of model.sillFrames ?? []) {
    if (frame.role === 'wall-continuation' && frame.wallId) {
      const wallSection = names.walls.get(frame.wallId);
      if (!wallSection) throw new Error(`Continuation ${frame.id} references a missing wall section.`);
      names.sills.set(frame.id, wallSection);
      continue;
    }
    const verticalY = frame.role !== 'sill-link' && frame.direction === 'y';
    // Ignore floating-point noise from CAD, retaining twelve significant digits.
    const numeric = [verticalY ? frame.width : frame.depth, verticalY ? frame.depth : frame.width,
      frame.section.area, frame.section.as2, frame.section.as3, frame.section.i22, frame.section.i33,
      frame.section.torsion, frame.stiffnessFactor ?? 1].map(value => value.toPrecision(12));
    const key = `${materialKey(frame.material)}|${numeric.join('|')}`;
    let name = sillSections.get(key);
    if (!name) {
      const family = (frame.stiffnessFactor ?? 1) > 1 ? 'RIGID' : 'LOWER';
      name = claim('sections', `ALFEIZAR_${family === 'RIGID' ? 'RIGIDO' : 'INFERIOR'}_${++sillCounts[family]}`);
      sillSections.set(key, name);
    }
    names.sills.set(frame.id, name);
  }
  return names;
}

function validateNames(value: unknown): void {
  if (typeof value === 'string') {
    if (!value.trim() || value !== value.trim() || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Los nombres ETABS no pueden estar vacios ni contener caracteres de control o espacios al inicio/final.');
  } else if (value && typeof value === 'object') for (const item of Object.values(value)) validateNames(item);
}

export function materialKey(material: ElasticMaterial): string { return `${material.elasticModulus}|${material.shearModulus}|${material.poissonRatio ?? ''}|${material.thermalCoefficient ?? ''}|${material.weightPerVolume ?? ''}|${material.compressiveStrength ?? ''}`; }
export function roleMaterialKey(role: 'wall' | 'lintel' | 'solera', material: ElasticMaterial): string { return `${role === 'wall' ? 'wall' : 'concrete'}:${materialKey(material)}`; }
export function horizontalSectionKey(width: number, depth: number, material: ElasticMaterial): string { return `${width}|${depth}|${materialKey(material)}`; }
export function lintelSectionKey(frame: SpatialLintelFrameElement): string {
  return `${horizontalSectionKey(frame.width, frame.depth, frame.material)}|${frame.role ?? 'lintel'}|${frame.equivalentSection ? JSON.stringify(frame.equivalentSection) : ''}`;
}

/** One section per rigid arm alike: its size, material and stiffness, and whether it keeps its torsion. */
export const armSectionKey = (arm: { width: number; depth: number; material: ElasticMaterial; stiffnessFactor: number; torsionFree?: boolean }) =>
  `${horizontalSectionKey(arm.width, arm.depth, arm.material)}|${arm.stiffnessFactor}${arm.torsionFree ? '|torsion-free' : ''}`;
