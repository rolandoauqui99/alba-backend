import { eItemType, requireEtabsCapabilities, type EtabsClient } from 'csi-ts';
import type { EtabsColor } from '../../appearance/EtabsColor.js';
import { CsiColorAdapter } from '@app-alba/colors';
import { lintelPieces } from '@app-alba/structural-core/domain/LintelPieces';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';

export type EtabsGroupCategory = 'walls' | 'wallsX' | 'wallsY' | 'lintels' | 'soleras' | 'sills';
export interface EtabsGroupDefinition { name: string; color?: EtabsColor }
export interface EtabsGroupOptions {
  categories?: Partial<Record<EtabsGroupCategory, EtabsGroupDefinition | false>>;
  /** Name template must include {level}. Contains all existing frames of that level. */
  byLevel?: EtabsGroupDefinition | false;
  /** Name template must include {tag}. Contains only vertical frames of that wall across levels. */
  byWall?: EtabsGroupDefinition | false;
  /** Criteria combine with AND; entries within a criterion combine with OR. */
  custom?: readonly (EtabsGroupDefinition & { select: {
    categories?: readonly EtabsGroupCategory[]; levels?: readonly string[]; wallTags?: readonly string[];
  } })[];
}
export interface PreparedEtabsGroup { name: string; color: number; frameIds: string[] }
interface FrameInfo { id: string; category: Exclude<EtabsGroupCategory, 'walls'>; level: string; wallTag?: string }
const categoryNames = ['walls', 'wallsX', 'wallsY', 'lintels', 'soleras', 'sills'] as const;

/** Pure plan, before model replacement. End-offset representations have no explicit solera frames. */
export function prepareEtabsGroups(model: SpatialStructuralModel, options: EtabsGroupOptions | false | undefined, includeSoleras = true): PreparedEtabsGroup[] {
  if (!options) return [];
  const frames: FrameInfo[] = [
    ...model.wallPiers.map(frame => ({ id: frame.id, category: frame.direction === 'x' ? 'wallsX' as const : 'wallsY' as const,
      level: frame.levelId, wallTag: frame.wallId })),
    ...model.lintels.flatMap(lintelPieces).map(frame => ({ id: frame.id, category: frame.role === 'sill' ? 'sills' as const : 'lintels' as const, level: frame.levelId })),
    ...(model.sillFrames ?? []).map(frame => ({ id: frame.id, category: frame.role === 'wall-continuation'
      ? frame.direction === 'x' ? 'wallsX' as const : 'wallsY' as const : 'sills' as const, level: frame.levelId, ...(frame.wallId ? { wallTag: frame.wallId } : {}) })),
    ...(includeSoleras ? model.rigidArms.map(frame => ({ id: frame.id, category: 'soleras' as const, level: frame.levelId, wallTag: frame.wallId })) : []),
  ];
  const planned: PreparedEtabsGroup[] = [];
  const used = new Set<string>();
  const add = (definition: EtabsGroupDefinition, members: FrameInfo[]) => {
    if (!definition.name.trim() || definition.name !== definition.name.trim() || /[\x00-\x1f\x7f]/.test(definition.name) || definition.name.toLowerCase() === 'all') {
      throw new Error('Indica un nombre de Group valido, sin espacios extremos; ALL esta reservado por ETABS.');
    }
    const color = new CsiColorAdapter().resolve(definition.color ?? -1);
    if (!members.length) return;
    const key = definition.name.toLowerCase();
    if (used.has(key)) throw new Error(`El Group "${definition.name}" esta repetido. Usa nombres distintos o un unico grupo con varios criterios.`);
    used.add(key);
    planned.push({ name: definition.name, color, frameIds: [...new Set(members.map(frame => frame.id))] });
  };
  const matchesCategory = (frame: FrameInfo, category: EtabsGroupCategory) => category === 'walls'
    ? frame.category === 'wallsX' || frame.category === 'wallsY' : frame.category === category;
  for (const [category, definition] of Object.entries(options.categories ?? {})) {
    if (!categoryNames.includes(category as EtabsGroupCategory)) throw new Error(`Categoria de Group desconocida: ${category}.`);
    if (definition) add(definition, frames.filter(frame => matchesCategory(frame, category as EtabsGroupCategory)));
  }
  if (options.byLevel) {
    const definition = options.byLevel;
    if (!definition.name.includes('{level}')) throw new Error('El nombre de byLevel debe incluir {level}.');
    for (const floor of model.floorConstraints) add({ ...definition, name: definition.name.replaceAll('{level}', floor.levelId) }, frames.filter(frame => frame.level === floor.levelId));
  }
  if (options.byWall) {
    const definition = options.byWall;
    if (!definition.name.includes('{tag}')) throw new Error('El nombre de byWall debe incluir {tag}.');
    for (const tag of new Set(model.wallPiers.map(wall => wall.wallId))) add({ ...definition, name: definition.name.replaceAll('{tag}', tag) },
      frames.filter(frame => frame.wallTag === tag && matchesCategory(frame, 'walls')));
  }
  const knownLevels = new Set(model.floorConstraints.map(floor => floor.levelId));
  const knownWalls = new Set(model.wallPiers.map(wall => wall.wallId));
  for (const custom of options.custom ?? []) {
    const { categories, levels, wallTags } = custom.select;
    for (const list of [categories, levels, wallTags]) if (list && !list.length) throw new Error('Los criterios de un Group no pueden ser listas vacias.');
    if (categories?.some(value => !categoryNames.includes(value))) throw new Error(`Categorias invalidas para ${custom.name}.`);
    if (levels?.some(value => !knownLevels.has(value))) throw new Error(`Nivel desconocido en el Group ${custom.name}.`);
    if (wallTags?.some(value => !knownWalls.has(value))) throw new Error(`Tag de muro desconocido en el Group ${custom.name}.`);
    add(custom, frames.filter(frame => (!categories || categories.some(category => matchesCategory(frame, category)))
      && (!levels || levels.includes(frame.level)) && (!wallTags || (frame.wallTag !== undefined && wallTags.includes(frame.wallTag)))));
  }
  return planned;
}

export class EtabsGroupWriter {
  constructor(private readonly client: EtabsClient) {}
  preflight(groups: readonly PreparedEtabsGroup[]): void {
    if (groups.length) requireEtabsCapabilities(this.client, [
      { api: 'cGroup', method: 'SetGroup' }, { api: 'cGroup', method: 'GetAssignments' }, { api: 'cFrameObj', method: 'SetGroupAssign' },
    ]);
  }
  async write(groups: readonly PreparedEtabsGroup[], frames: ReadonlyMap<string, string>): Promise<void> {
    for (const group of groups) {
      const expected = group.frameIds.map(id => {
        const name = frames.get(id);
        if (!name) throw new Error(`No existe el frame ${id} para el Group ${group.name}.`);
        return name;
      });
      // Selection only; do not turn organizational groups into design/staged-construction groups.
      await this.client.group.setGroup(group.name, group.color, true, false, false, false, false, false, false, false, false, false, false);
      for (const name of expected) await this.client.frameObj.setGroupAssign(name, group.name, false, eItemType.Objects);
      const assigned = await this.client.group.getAssignments(group.name);
      const actual = new Set(assigned.objectName.filter((_, i) => assigned.objectType[i] === 2));
      if (actual.size !== expected.length || expected.some(name => !actual.has(name))) {
        const missing = expected.filter(name => !actual.has(name));
        const expectedSet = new Set(expected);
        const extra = [...actual].filter(name => !expectedSet.has(name));
        throw new Error(`ETABS no confirmo todas las asignaciones del Group ${group.name}: esperadas=${expected.length}, unicas=${expectedSet.size}, recibidas=${actual.size}; faltantes=${missing.slice(0, 8).join(', ') || 'ninguna'}; adicionales=${extra.slice(0, 8).join(', ') || 'ninguna'}.`);
      }
    }
  }
}

