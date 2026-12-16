import { copyableRefs } from '../project/editor/GeometryCopy.js';
import { viewCases } from '../project/seismicCases.js';
import { withCombinations, type SeismicCombination } from '../project/seismicCombinations.js';
import type { StageId } from '../project/stageSpec.js';
import {planPanels,slabPanelLayer} from '../project/slabPanels.js';
import {canDeleteEntities} from '../project/editor/EntityDeletion.js';
import type { WallStoryAction } from '@app-alba/structural-core/domain/types';
import { DEFAULT_PLAN_SNAP_SETTINGS } from '../project/snapPreferences.js';
import { editorSelectionRefs, projectEditor, selectionFromRefs } from '../project/editor/ProjectEditor.js';
import type { EntityRef } from '../project/editor/EditorContracts.js';
import { currentJobRecords } from '../project/jobs.js';
import { planObjects, type PlanObject } from '../project/geometry.js';
import { RESULT_CATEGORY } from '../project/planCatalog.js';
import type { ProjectDocument, ProjectSettings } from '../project/ProjectDocument.js';
import type { ReferenceSelection, Selection } from '../project/workspaceStore.js';
import type { BuildingVerificationResult,EngineCaseSummary, EngineSummary, StructuralAnalysisResult } from '../../shared/contracts.js';
import type { WorkspaceState } from '../project/workspaceStore.js';

export const adjustConnected = (state: WorkspaceState): boolean => state.view.adjustConnected ?? state.preferences.adjustConnected;
export const gridVisible = (state: WorkspaceState): boolean => state.view.grid ?? state.preferences.grid;

export const snapSettings = (state: WorkspaceState) => state.view.snap ?? DEFAULT_PLAN_SNAP_SETTINGS;

/** Whether the plan on screen accepts changes. */
export function canEditPlan(state: WorkspaceState): boolean {
  return !state.view.coating && !state.busy && state.view.mode === 'plan' && state.view.renderer !== '3d' && !!state.document.settings.geometry;
}

/** What an edit would act on; nothing while any of it is on a locked layer. */
export function editableSelection(state: WorkspaceState): readonly string[] {
  if (!canEditPlan(state)) return [];
  const panels=planPanels(state.document.settings);
  const refs=editorSelectionRefs(state.document,state.selection);
  if(refs.some(ref=>ref.kind!=='object'&&ref.kind!=='slab'))return [];
  if(refs.some(ref=>ref.kind==='slab'&&state.view.lockedLayers?.includes(slabPanelLayer(state.document.settings,panels.find(p=>p.id===ref.id)!))))return [];
  const ids=refs.flatMap(ref=>ref.kind==='object'?[ref.id]:ref.kind==='slab'?panels.filter(p=>p.id===ref.id&&p.sourceHandle).map(p=>p.sourceHandle!):[]);
  const locked = planObjects(state.document.settings).some((object) => ids.includes(object.handle) && state.view.lockedLayers?.includes(object.layer));
  return locked ? [] : ids;
}

/** The axes or openings selected, when the Move tool can take all of them. */
export function movableReferences(state: WorkspaceState): readonly EntityRef[] {
  if (!canEditPlan(state)) return [];
  const refs = editorSelectionRefs(state.document, state.selection);
  return refs.length && projectEditor.selected(state.document, refs).every((entity) => entity.reference?.move) ? refs : [];
}

export const selectedReference = (selection: Selection): ReferenceSelection | undefined =>
  selection?.kind === 'grid' || selection?.kind === 'dimension' || selection?.kind === 'opening' || selection?.kind === 'stair' ? selection : undefined;

export function copyableSelection(state: WorkspaceState) {
  return canEditPlan(state)
    ? copyableRefs(state.document.settings, editorSelectionRefs(state.document, state.selection), state.view.lockedLayers)
    : [];
}

/** The one object whose contour can be edited: any drawing object, slabs drawn or imported among them. A detected slab has no contour of its own yet. */
export function contourEditHandle(state: WorkspaceState): string | undefined {
  const ids = editableSelection(state);
  if (ids.length !== 1) return undefined;
  const object = planObjects(state.document.settings).find((item) => item.handle === ids[0]);
  if (!object || object.excluded) return undefined;
  return object.handle;
}

/** A detected slab alone is selected: it needs a contour of its own for its contour to be edited. */
export function selectedDetectedSlab(state: WorkspaceState): boolean {
  if (!canEditPlan(state)) return false;
  const refs = editorSelectionRefs(state.document, state.selection), ref = refs[0];
  if (refs.length !== 1 || ref?.kind !== 'slab') return false;
  const panel = planPanels(state.document.settings).find((item) => item.id === ref.id);
  return !!panel && !panel.sourceHandle && !state.view.lockedLayers?.includes(slabPanelLayer(state.document.settings, panel));
}

export { ENGINE_LABELS } from '../../shared/engines.js';

export function levelIds(state: WorkspaceState): string[] {
  return state.document.settings.building.levels.map((level) => level.id);
}

export function activeLevelId(state: WorkspaceState): string | undefined {
  const ids = levelIds(state);
  return state.view.levelId && ids.includes(state.view.levelId) ? state.view.levelId : ids[0];
}

/** The engine in view; with the engineer's combinations among its cases, where they are given. */
export function activeEngine(analysis: StructuralAnalysisResult | undefined, engine: string | undefined, combinations?: readonly SeismicCombination[]): EngineSummary | undefined {
  const own = analysis?.engines.find((item) => item.engine === engine) ?? analysis?.engines[0];
  return own && withCombinations(own, combinations);
}

/** The case in view, among those looked at in the stage: the demand of X until another is chosen. */
export function activeCase(engine: EngineSummary | undefined, caseId: string | undefined, stage?: StageId): EngineCaseSummary | undefined {
  if (!engine) return undefined;
  const cases = viewCases(engine, stage);
  return cases.find((item) => item.caseId === caseId) ?? cases[0] ?? engine.cases[0];
}

/** Direction of a seismic case from its name (SX, SX_ACC_POS, …). */
export function caseDirection(caseId: string): 'x' | 'y' | undefined {
  const head = caseId.toUpperCase().split('_')[0]!;
  return head.endsWith('X') ? 'x' : head.endsWith('Y') ? 'y' : undefined;
}

/** With its sign where the engine gives one, and its magnitude otherwise. */
export const wallShear = (action: WallStoryAction): number => action.signedShear ?? action.shear;
export const wallMoment = (action: WallStoryAction): number => action.signedMoment ?? action.moment;

export { sameTag } from '../project/geometry.js';

export function selectedObject(settings: ProjectSettings, selection: Selection): PlanObject | undefined {
  return selection?.kind === 'object' ? planObjects(settings).find((object) => object.handle === selection.handle) : undefined;
}

/** The name by which results know the selected wall, if a wall is selected. */
export function selectedWallName(settings: ProjectSettings, selection: Selection): string | undefined {
  if (selection?.kind === 'wall') return selection.id;
  const object = selectedObject(settings, selection);
  return object?.category === RESULT_CATEGORY ? object.name : undefined;
}

/** The names of every lintel selected, one or several. */
export function selectedLintelNames(document: ProjectDocument, selection: Selection): string[] {
  const selections = selection?.kind === 'multiple' ? selection.items.map((ref) => selectionFromRefs(document, [ref])) : [selection];
  const objects = selections.map((item) => selectedObject(document.settings, item));
  return [...new Set(objects.flatMap((object) => object?.category === 'lintel' ? [object.name] : []))];
}

/** The names of every wall selected, one or several. */
export function selectedWallNames(document: ProjectDocument, selection: Selection): string[] {
  const names = selection?.kind === 'multiple'
    ? selection.items.map((ref) => selectedWallName(document.settings, selectionFromRefs(document, [ref])))
    : [selectedWallName(document.settings, selection)];
  return [...new Set(names.filter((name): name is string => !!name))];
}



/** Typical-plan thickness table: one row per wall at the first declared storey. */
export function firstLevelThickness(result:{levels:readonly {id:string}[];thickness:BuildingVerificationResult['thickness']}){
  const first=result.levels[0]?.id??result.thickness[0]?.levelId;
  return result.thickness.filter(row=>row.levelId===first);
}

/** Results selections never refer to a cell from another run or an obsolete geometry. */
export function selectedTributary(document: import('../project/ProjectDocument.js').ProjectDocument, selection: Selection) {
  if(selection?.kind!=='tributary') return undefined;
  const record=currentJobRecords(document).verification??currentJobRecords(document).metering;
  return record?.runId===selection.runId ? record.data.plan.tributary[selection.index] : undefined;
}

/** Deleted source objects and slab panels share the same editor transaction. */
export function deletableSelection(state:WorkspaceState){
 if(state.busy||state.view.coating||state.view.drawing||state.view.primitive)return [];
 const refs=editorSelectionRefs(state.document,state.selection);
 return canDeleteEntities(state.document,refs,state.view.lockedLayers)?refs:[];
}

/** Toolbar and canvas share the same available result and visibility: shown only when the engineer turns it on. */
export function tributaryDisplay(state:WorkspaceState){
 const jobs=currentJobRecords(state.document),record=jobs.verification??jobs.metering;
 const available=!!record?.data.plan.tributary.length;
 const visible=available&&(state.view.tributary??false);
 return {record,available,visible};
}
