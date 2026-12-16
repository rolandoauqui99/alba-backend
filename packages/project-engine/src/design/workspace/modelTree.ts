import { bondBeams } from '../project/bondBeams.js';
import { planObjects, sameTag } from '../project/geometry.js';
import { currentJobRecords } from '../project/jobs.js';
import { isOnLevel } from '../project/objectLevels.js';
import { behaviorOf, LISTED_CATEGORIES, projectPlan } from '../project/planCatalog.js';
import type { ProjectDocument } from '../project/ProjectDocument.js';
import { createSignal } from '../project/signal.js';
import { planPanels } from '../project/slabPanels.js';
import type { Selection } from '../project/workspaceStore.js';
import type { Bounds } from './planGeometry.js';
import { selectedWallName } from './selectors.js';

/** The plan can be asked to show something from anywhere; if none is open, nobody answers. */
const frameRequests = createSignal<Bounds>();
export const requestPlanFrame = frameRequests.emit;
export const onPlanFrameRequest = frameRequests.subscribe;

export interface ModelTreeItem { key: string; label: string; selection: NonNullable<Selection>; selected: boolean }
export interface ModelTreeGroup { id: string; label: string; items: readonly ModelTreeItem[] }

function wallsOf(document: ProjectDocument): readonly { id: string; direction: 'x' | 'y' }[] {
  const jobs = currentJobRecords(document), verification = (jobs.verification ?? jobs.metering)?.data;
  return (projectPlan(document.settings) ?? verification?.plan)?.walls.map((wall) => ({ id: wall.tag, direction: wall.direction }))
    ?? [...new Map((jobs.model?.data.walls ?? jobs.analysis?.data.walls ?? []).map((wall) => [wall.id, { id: wall.id, direction: wall.direction }])).values()];
}

/** C2 before C10, as anyone would read them. */
const naturalOrder = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/** What stands on a level, by kind of object, in the order of their names; kinds with nothing there are left out. */
export function modelTreeGroups(document: ProjectDocument, levelId: string | undefined, selection: Selection): readonly ModelTreeGroup[] {
  const { settings } = document, on = (key: string) => !levelId || isOnLevel(settings, key, levelId), level = levelId ? { levelId } : {};
  const objects = planObjects(settings).filter((object) => !object.excluded && on(object.handle));
  const selectedWall = selectedWallName(settings, selection);
  const walls = wallsOf(document).filter((wall) => {
    const object = planObjects(settings).find((candidate) => candidate.category === 'wall' && sameTag(candidate.name, wall.id));
    return !object || objects.includes(object);
  });
  const groups: ModelTreeGroup[] = [
    ...(['x', 'y'] as const).map((direction) => ({ id: `walls-${direction}`, label: `Muros ${direction.toUpperCase()}`, items: walls.filter((wall) => wall.direction === direction).map((wall): ModelTreeItem => (
      { key: wall.id, label: wall.id, selection: { kind: 'wall', id: wall.id, ...level }, selected: !!selectedWall && sameTag(selectedWall, wall.id) })) })),
    { id: 'bond-beams', label: 'Soleras', items: bondBeams(settings).filter((beam) => beam.levelId === levelId).map((beam): ModelTreeItem => (
      { key: beam.id, label: beam.label, selection: { kind: 'bond-beam', id: beam.id, levelId: beam.levelId }, selected: selection?.kind === 'bond-beam' && selection.id === beam.id })) },
    { id: 'slabs', label: 'Losas', items: planPanels(settings).filter((panel) => on(panel.id)).map((panel): ModelTreeItem => (
      { key: panel.id, label: panel.label, selection: { kind: 'slab', id: panel.id, ...level }, selected: selection?.kind === 'slab' && selection.id === panel.id })) },
    ...LISTED_CATEGORIES.map((category) => ({ id: category, label: behaviorOf(category)!.plural, items: objects.filter((object) => object.category === category).map((object): ModelTreeItem => (
      { key: object.handle, label: object.name, selection: { kind: 'object', handle: object.handle, ...level }, selected: selection?.kind === 'object' && selection.handle === object.handle })) })),
  ];
  return groups.filter((group) => group.items.length).map((group) => ({ ...group, items: [...group.items].sort((a, b) => naturalOrder.compare(a.label, b.label)) }));
}

const searchable = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The objects whose name contains what was typed, whatever its case or accents; kinds left empty disappear. */
export function filterModelTree(groups: readonly ModelTreeGroup[], query: string): readonly ModelTreeGroup[] {
  const wanted = searchable(query.trim());
  if (!wanted) return groups;
  return groups.map((group) => ({ ...group, items: group.items.filter((item) => searchable(item.label).includes(wanted)) })).filter((group) => group.items.length);
}
