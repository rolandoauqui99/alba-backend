import type { ProgressUpdate } from '../../shared/contracts.js';
import { analysisLevels } from './stairBox.js';
import { DEFAULT_PREFERENCES, type Preferences } from './preferences.js';
import {planPanels,activateSlabContour,existingSlabContour,withDetectedSlabContours,withSlabContourEdits} from './slabPanels.js';
import { followRelations, rebasedRelations } from './objectRelations.js';
import {validateStructuralContour} from './editor/StructuralAssignment.js';
import {newImmediateError} from './planValidation.js';
import {freshGeometryImport} from './freshGeometryImport.js';
import type {ProjectGeometry} from '../../shared/contracts.js';
import {prepareEntityDeletion} from './editor/EntityDeletion.js';
import {TypedEvents,type EventSource} from './TypedEvents.js';
import type {WorkspaceEvents} from './workspaceEvents.js';
import {drawingLayers,assignDrawingLayer,layerView,roleDrawingLayer,withDrawingLayer} from './drawingLayers.js';
import type {EntityRef} from './editor/EditorContracts.js';
import { inScope, type DesignScope } from './confinementScope.js';
import {editorSelectionRefs,selectionFromRefs,selectionController,editorSnapshot,restoreEditorSnapshot,transactionSnapshot,counterSnapshot,type EditorHistoryEntry,type EditorTransaction} from './editor/ProjectEditor.js';
import type { LogLevel } from '../workflow/WorkflowCoordinator.js';
import type { CreatedObject, PlanEdits } from '@app-alba/analysis-core/geometry/ProjectGeometry';
import { planObjects as planObjectsForPolicy,objectNamed } from './geometry.js';
import { emptyGeometry, RESULT_CATEGORY, withLayerFor } from './planCatalog.js';
import { JOBS, affectedJobs, type Requirement } from './jobs.js';
import {
  createProjectDocument,
  INPUT_SECTIONS,
  type ConfinementElementRecord,
  type InputSection,
  type JobData,
  type JobId,
  type JobRecord,
  type ProjectDocument,
  type ProjectSettings,
} from './ProjectDocument.js';
import type { StageId } from './stages.js';

/** An axis, a dimension or an opening: references of the plan, selected like anything else. */
export interface ReferenceSelection { kind: 'grid' | 'dimension' | 'opening' | 'stair'; id: string; levelId?: string }

export type Selection =
  /** An object of the project's plan. */
  | { kind: 'object'; handle: string; levelId?: string }
  | {kind:'multiple';items:readonly EntityRef[];levelId?:string}
  /** A wall known by name only, as in the results of a project without a plan. */
  | { kind: 'wall'; id: string; levelId?: string }
  | { kind: 'level'; id: string }
  | {kind:'bond-beam';id:string;levelId?:string}
  | { kind: 'slab'; id:string; levelId?:string }
  | ReferenceSelection
  | { kind: 'density'; direction: 'x' | 'y'; levelId?: string }
  /** One computed cell, identified within the verification that produced it. */
  | { kind: 'tributary'; index: number; runId: string; levelId?: string }
  | undefined;

export type ViewMode = 'plan' | 'deformed';

export type DialogId =
  | 'element-numbering' | 'layers' | 'local-shear-detail' | 'seismic-weight' | 'select-similar' | 'result-detail' | 'project' | 'levels' | 'import' | 'structural-plan' | 'house-generator' | 'numberFormat' | 'section' | 'wall-forces' | 'materials' | 'assignMaterials' | 'loads'
  | 'transverse-length' | 'seismic' | 'analysis' | 'confinement' | 'documentation' | 'connections' | 'units' | 'areaLoads' | 'cracking' | 'elastic-forces' | 'barCatalogs' | 'confinement-detail' | 'confinement-element' | 'workflow' | 'design-spectrum' | 'story-shears' | 'irregularities' | 'grids' | 'element-types' | 'export-stiffness' | 'export-wall-forces' | 'export-sections-word' | 'export-etabs-sections' | 'export-etabs-model' | 'export-metering' | 'export-calculation-report' | 'export-revit' | 'export-navisworks' | 'export-budget' | 'time-history' | 'pushover' | 'start' | 'new-project' | 'preferences' | 'export-plan' | 'export-tributary' | 'export-sections' | 'export-confinement' | 'foundation' | 'slabs' | 'slab-sizing' | 'seismic-combinations' | 'run-analysis' | 'analysis-cases' | 'finishes' | 'masonry-units' | 'programs' | 'excel-style' | 'stairs' | 'export-structural' | 'export-foundation' | 'export-details';

export interface LogEntry { id: number; time: string; level: LogLevel; message: string }

export interface ViewState {
  /** The modifying tool in use (trim, extend, corner, offset, align, array). */
  modifyTool?: ('trim' | 'extend' | 'corner' | 'offset' | 'align' | 'array') | undefined;
  /** Which objects a click or a window may select. */
  selectionFilter?: import('./editor/GeometryOperations.js').SelectionFilter | undefined;
  /** What the tags of the plan say. */
  tagFields?: readonly import('./documentation/objectTags.js').TagField[] | undefined;
  /** What is drawn from now on belongs only to the active level. */
  drawOnLevel?: boolean | undefined;
  /** Levels not shown. */
  hiddenLevels?: readonly string[] | undefined;
  /** Entities put out of sight one by one, by their key: of the view, the model keeps them. */
  hiddenEntities?: readonly string[] | undefined;
  /** Placing an opening: the next click on a wall or a slab. */
  openingTool?: 'wall' | 'slab' | undefined;
  /** Drawing a stair between two supports. */
  stairPick?: true | undefined;
  /** The dimension being placed, when the tool is on. */
  dimensionTool?: import('./references/planDimensions.js').DimensionKind | undefined;
  coatingPreview?:import('./coatingAssignments.js').CoatingPreview|undefined;
  coating?:import('./coatingAssignments.js').CoatingDraft|undefined;
  mode: ViewMode;
  renderer?:'2d'|'3d';
  /** Visibility of the plan grid. Unset shows the grid. */
  grid?: boolean;
  hiddenLayers?:readonly string[];
  lockedLayers?:readonly string[];
  /** Overlay; unset follows the active stage. */
  tributary?: boolean;
  /** The combinations left behind by Rand, last on top: this session's only. */
  tributaryColorHistory?: readonly import('./tributaryLayers.js').TributaryLayerColors[];
  /** Presentation only; by default a slab shows its direction only when selected. */
  slabDirections?: boolean;
  /** The architecture of a generated house, faint beneath the plan. */
  architecture?: boolean;
  levelId?: string;
  engine?: string;
  caseId?: string;
  /** Type of object being drawn on the plan; absent while selecting. */
  drawing?: string|undefined;
  /** Matching properties: the object they are taken from, once picked, and which of them; unset keys, all it offers. */
  matching?: { source?: string; keys?: readonly string[] }|undefined;
  /** Opening walls as masonry is built: a door or a window, of this width in metres. */
  masonryOpening?: { kind: import('./wallOpenings.js').MasonryOpeningKind; width: number }|undefined;
  /** The last tool command run, which Enter or Space on the command line runs again. */
  lastCommand?: string|undefined;
  /** Picking rooms on the plan, each to be a slab. */
  slabPick?: boolean|undefined;
  /** The element of step 8 shown on its own. */
  confinementElement?: import('./confinementLayout.js').ConfinementElementRef|undefined;
  /** The project's origin being picked on the plan. */
  originPick?: boolean|undefined;
  /** Showing the confinement the plan lacks, to make it or not. */
  confining?: boolean|undefined;
  /** Where the clicks of a straight piece lie while drawing it; unset, on its axis. */
  drawLocation?: import('./objectCreation.js').DrawLocation|undefined;
  /** Reference geometry being drawn on the plan. */
  primitive?: ('point' | 'segment' | 'polyline' | 'polygon')|undefined;
  /** Unset: the defaults of the editor. */
  /** Editing preference; changing it does not modify geometry or results. */
  adjustConnected?: boolean;
  snap?: import('@app-alba/editor-core').SnapSettings;
  /** The contour of what is selected can be reshaped. Selecting alone does not offer it. */
  editContour?: boolean;
  /** A confinement element chosen in the results, to be reviewed by hand. */
  /** Each drawing command is a new stroke, even of the same kind as the one in progress. */
  drawSession?: number;
  /** Change asked of the selection, whose values are being entered. */
  editOperation?: import('./editor/GeometryAdapter.js').EditOperation|undefined;
}

export interface WorkspaceState {
  preferences: Preferences;
  document: ProjectDocument;
  /**
   * False until a project is created or opened: the application then shows its start screen alone. The document
   * behind it is a blank one nobody sees.
   */
  projectOpen: boolean;
  /** Behind the start screen, the project of the last session, kept by the autosave: it can be taken up again. */
  resumable?: boolean;
  filePath?: string;
  dirty: boolean;
  /** Job being executed; inputs are locked meanwhile. */
  runningJob?: JobId;
  /** While busy: what the work reports, and its place in the flow when it is part of one. */
  activity?: {
    message?: string; step?: { index: number; total: number };
    /** A task outside the flow, by name, and its stages by key, in order: the step is the stage it is in. */
    task?: string; stages?: readonly { key: string; name: string }[];
    /** How far along the stage, counted, when the work counts it. */
    count?: { done: number; total: number };
  };
  busy: boolean;
  importing:boolean;
  log: readonly LogEntry[];
  selection: Selection;
  activeStage: StageId;
  view: ViewState;
  dialog?: DialogId;
  /** Earlier states of the plan edits in this session, latest last. */
  planRedoHistory?:readonly EditorHistoryEntry[];
  planEditHistory: readonly (PlanEdits|EditorHistoryEntry)[];
}

/** Takes the engineer to where a missing input is set. */
export function requirementAction({ fix }: Requirement): WorkspaceAction {
  if (typeof fix === 'string') return { type: 'dialog', dialog: fix };
  if ('draw' in fix) return { type: 'draw', category: fix.draw };
  return { type: 'select', selection: 'slab' in fix ? { kind: 'slab', id: fix.slab } : { kind: 'object', handle: fix.object } };
}

export type WorkspaceAction =
  | { type: 'resume' }
  | { type: 'settings'; section: InputSection; update: (settings: ProjectSettings) => ProjectSettings }
  | {type:'settings-batch';base:ProjectSettings;next:ProjectSettings;sections:readonly InputSection[]}
  | {type:'invalidate-job';id:JobId}
  | { type: 'commit'; id: JobId; record: JobRecord<JobData[JobId]> }
  /** One element designed in the confinement window; time is supplied by the caller. */
  | { type: 'commit-design'; element: ConfinementElementRecord; finishedAt: Date }
  /** Every element designed at once: they replace the earlier ones of the same ids. */
  /** With a scope, every wall element in it is replaced by the run, and the rest are kept. */
  | { type: 'commit-designs'; elements: readonly ConfinementElementRecord[]; finishedAt: Date; scope?: DesignScope }
  | { type: 'load'; document: ProjectDocument; filePath?: string }
  | { type: 'saved'; filePath: string }
  | {type:'importing';active:boolean}
  | { type: 'busy'; busy: boolean; job?: JobId }
  | { type: 'log'; level: LogLevel; message: string; time: string }
  | { type: 'flow-step'; job: JobId; index: number; total: number }
  /** A task outside the flow starts, with its stages; busy until `busy: false`. */
  | { type: 'task'; task: string; stages: readonly { key: string; name: string }[] }
  /** A stage of the task the renderer runs itself starts. */
  | { type: 'task-stage'; key: string }
  /** What the call running says it is doing: its stage and how far along it. */
  | { type: 'progress'; update: ProgressUpdate }
  | { type: 'clear-log' }
  | { type: 'select'; selection: Selection; additive?:boolean }
  /** All of them at once, in place of what was selected: a range of rows, say. */
  | { type: 'select-many'; selections: readonly Selection[] }
  | {type:'edit-batch';transaction:EditorTransaction}
  | { type: 'stage'; stage: StageId }
  | { type: 'view'; view: Partial<ViewState> }
  | { type: 'preferences'; preferences: Partial<Preferences> }
  | { type: 'dialog'; dialog?: DialogId }
  | {type:'delete-objects';handles:readonly string[]}
  | {type:'delete-entities';refs:readonly EntityRef[]}
  | { type: 'plan-edits'; planEdits: PlanEdits }
  | { type: 'draw'; category?: string }
  | { type: 'create-object'; object: CreatedObject }
  | { type: 'keep-detected-slabs'; objects: readonly CreatedObject[] }
  | { type: 'redo-plan-edit' }
  | { type: 'undo-plan-edit' }
  | { type: 'apply-import'; geometry: ProjectGeometry };

const LOG_LIMIT = 500;
const EDIT_HISTORY = 50;

export function initialWorkspaceState(document: ProjectDocument, preferences: Preferences = DEFAULT_PREFERENCES, projectOpen = true): WorkspaceState {
  return { preferences, document, projectOpen, dirty: false, busy: false, importing:false, log: [], planEditHistory: [], selection: undefined, activeStage: 'geometry', view: { mode: 'plan',...layerView(document.settings) } };
}

/** A result names a wall; the selection keeps the object, which stays the same if it is renamed. */
function resolved(selection: Selection, settings: ProjectSettings): Selection {
  if (selection?.kind !== 'wall') return selection;
  const wall = objectNamed(settings, RESULT_CATEGORY, selection.id);
  return wall ? { kind: 'object', handle: wall.handle, ...(selection.levelId ? { levelId: selection.levelId } : {}) } : selection;
}

function withPlanEdits(state: WorkspaceState, planEdits: PlanEdits): WorkspaceState {
  const { document } = state;
  const settings = { ...document.settings, planEdits };
  const revisions = { ...document.revisions, geometry: document.revisions.geometry + 1 };
  return { ...state, dirty: true, document: { ...document, settings, revisions } };
}

/** What was selected stays selected when its contour, which identifies it, changes. */
function withRenamedPanels(selection: Selection, renamed: ReadonlyMap<string, string>): Selection {
  if (selection?.kind === 'slab') { const id = renamed.get(selection.id); return id ? { ...selection, id } : selection; }
  if (selection?.kind === 'multiple') return { ...selection, items: selection.items.map((item) => { const id = item.kind === 'slab' ? renamed.get(item.id) : undefined; return id ? { ...item, id } : item; }) };
  return selection;
}

function reduceWorkspace(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'settings-batch':
    case 'settings': {
      // Incompatible edits are rejected while a job reads the inputs.
      if (state.busy) return state;
      if(action.type==='settings-batch' && (action.base!==state.document.settings||!action.sections.length))return state;
      const settings = action.type==='settings' ? action.update(state.document.settings) : action.next;
      if (settings === state.document.settings) return state;
      const sections=action.type==='settings' ? [action.section] : [...new Set(action.sections)];
      const revisions = { ...state.document.revisions };
      for(const section of sections) revisions[section]+=1;
      const changedEditor=settings.deletedSlabPanels!==state.document.settings.deletedSlabPanels||settings.planEdits!==state.document.settings.planEdits||settings.building.typicalFloor.slabAssignments!==state.document.settings.building.typicalFloor.slabAssignments;
      return { ...state, dirty: true, document: { ...state.document, settings, revisions },...(changedEditor?{planEditHistory:[...state.planEditHistory,{kind:'entities' as const,snapshot:editorSnapshot(state.document.settings),sections}].slice(-EDIT_HISTORY)}:{}) };
    }
    case 'invalidate-job': {
      const jobs={...state.document.jobs};delete jobs[action.id];
      return {...state,dirty:true,document:{...state.document,jobs}};
    }
    case 'commit':
      return { ...state, dirty: true, document: { ...state.document, jobs: { ...state.document.jobs, [action.id]: action.record } } };
    case 'commit-design':
      return reduceWorkspace(state, { type: 'commit-designs', elements: [action.element], finishedAt: action.finishedAt });
    case 'commit-designs': {
      const { document } = state;
      const previous = document.jobs.confinement;
      const dependencies=JOBS.confinement.upstream;
      const upstream=Object.fromEntries(dependencies.flatMap(id=>document.jobs[id]?[[id,document.jobs[id]!.runId]]:[]));
      // Preserve elements only while every declared upstream result remains identical.
      const replaced = new Set(action.elements.map((element) => element.id));
      // A run replaces the elements of its scope, so none of an earlier design stays there.
      const kept = previous && dependencies.every(id=>previous.upstream[id]===upstream[id]) ? previous.data.elements.filter((element) => !replaced.has(element.id) && !(action.scope && inScope(action.scope, element))) : [];
      const record: JobRecord<JobData['confinement']> = {
        runId: `confinement-${action.finishedAt.getTime()}`,
        finishedAt: action.finishedAt.toISOString(),
        inputs: Object.fromEntries(JOBS.confinement.inputs.map((section) => [section, document.revisions[section]])),
        upstream,
        data: { elements: [...kept, ...action.elements] },
      };
      return { ...state, dirty: true, document: { ...document, jobs: { ...document.jobs, confinement: record } } };
    }
    case 'load':
      return { ...initialWorkspaceState(action.document, state.preferences), ...(action.filePath ? { filePath: action.filePath } : {}), log: state.log };
    case 'saved':
      return { ...state, dirty: false, filePath: action.filePath };
    case 'importing': return state.importing===action.active?state:{...state,importing:action.active};
    case 'busy': {
      const { runningJob: _, activity: __, ...rest } = state;
      return action.busy ? { ...rest, busy: true, activity: {}, ...(action.job ? { runningJob: action.job } : {}) } : { ...rest, busy: false };
    }
    case 'task': {
      if (state.busy) return state;
      const first = action.stages[0];
      return { ...state, busy: true, activity: { task: action.task, stages: action.stages, step: { index: 1, total: Math.max(1, action.stages.length) }, ...(first ? { message: first.name } : {}) } };
    }
    case 'task-stage':
    case 'progress': {
      const activity = state.activity;
      if (!state.busy || !activity) return state;
      const key = action.type === 'task-stage' ? action.key : action.update.stage, stages = activity.stages ?? [], at = stages.findIndex((stage) => stage.key === key);
      const step = at >= 0 ? { index: at + 1, total: stages.length } : activity.step, moved = at >= 0 && at + 1 !== activity.step?.index;
      const update = action.type === 'progress' ? action.update : undefined;
      const count = update?.done !== undefined && update.total ? { done: update.done, total: update.total } : moved ? undefined : activity.count;
      const { count: _count, ...rest } = activity;
      return { ...state, activity: { ...rest, ...(step ? { step } : {}), ...(count ? { count } : {}), message: update?.message ?? stages[at]?.name ?? activity.message ?? '' } };
    }
    case 'flow-step':
      return state.busy ? { ...state, runningJob: action.job, activity: { step: { index: action.index, total: action.total } } } : state;
    case 'log': {
      const id = (state.log.at(-1)?.id ?? 0) + 1;
      return { ...state, log: [...state.log, { id, time: action.time, level: action.level, message: action.message }].slice(-LOG_LIMIT),
        ...(state.activity && action.level === 'info' ? { activity: { ...state.activity, message: action.message } } : {}) };
    }
    case 'clear-log':
      return { ...state, log: [] };
    case 'select': {
      const target=resolved(action.selection,state.document.settings);
      if(!action.additive)return {...state,selection:target?.kind==='multiple'?selectionFromRefs(state.document,target.items,target.levelId):target};
      const ref=editorSelectionRefs(state.document,target)[0];
      if(!ref)return {...state,selection:target};
      const items=selectionController.toggle(editorSelectionRefs(state.document,state.selection),ref);
      return {...state,selection:selectionFromRefs(state.document,items,target?.kind==='level'?undefined:target?.levelId)};
    }
    case 'select-many': {
      const targets=action.selections.map(selection=>resolved(selection,state.document.settings));
      const levels=new Set(targets.map(target=>target&&'levelId' in target?target.levelId:undefined));
      const levelId=levels.size===1?[...levels][0]:undefined;
      const refs=targets.flatMap(target=>editorSelectionRefs(state.document,target));
      // What is no object of the plan cannot be gathered with others: the last one chosen stands.
      return {...state,selection:refs.length?selectionFromRefs(state.document,refs,levelId):targets.at(-1)};
    }
    case 'edit-batch': {
      const {transaction}=action;
      if(state.busy||transaction.base!==state.document.settings||transaction.next===transaction.base||!transaction.sections.length)return state;
      const revisions={...state.document.revisions};
      for(const section of new Set(transaction.sections))revisions[section]+=1;
      return {...state,dirty:true,document:{...state.document,settings:transaction.next,revisions},planEditHistory:[...state.planEditHistory,{kind:'entities' as const,snapshot:transactionSnapshot(transaction),sections:transaction.sections}].slice(-EDIT_HISTORY)};
    }
    case 'stage':
      return { ...state, activeStage: action.stage,...(action.stage==='model'?{view:{...state.view,mode:'plan' as const}}:{}) };
    case 'preferences': {
      // A preference just set is what shows, over whatever the session had turned on or off.
      const view = Object.fromEntries(Object.entries(state.view).filter(([key]) => !(key in action.preferences))) as unknown as ViewState;
      return { ...state, view, preferences: { ...state.preferences, ...action.preferences } };
    }
    case 'view':
      return { ...state, view: { ...state.view, ...action.view } };
    case 'delete-objects':
    case 'delete-entities': {
      if(state.busy)return state;
      const refs=action.type==='delete-objects'?action.handles.map(id=>({kind:'object',id})):action.refs;
      const transaction=prepareEntityDeletion(state.document,refs,state.view.lockedLayers);
      return transaction?{...reduceWorkspace(state,{type:'edit-batch',transaction}),selection:undefined}:state;
    }
    case 'plan-edits': {
      if (state.busy) return state;
      const edited = withPlanEdits(state, action.planEdits);
      const contours = withSlabContourEdits(state.document.settings, edited.document.settings);
      if (contours.conflict) return reduceWorkspace(state, { type: 'log', level: 'error', message: 'Ya existe una losa con ese contorno.', time: new Date().toLocaleTimeString() });
      const refused = newImmediateError(state.document.settings, edited.document.settings);
      if (refused) return reduceWorkspace(state, { type: 'log', level: 'error', message: refused, time: new Date().toLocaleTimeString() });
      if (!contours.renamed.size) return { ...edited, planEditHistory: [...state.planEditHistory, state.document.settings.planEdits].slice(-EDIT_HISTORY) };
      // Undo must bring back the definition with the contour, not only the contour.
      const history = { kind: 'entities' as const, snapshot: editorSnapshot(state.document.settings), sections: ['geometry'] as const };
      return { ...edited, document: { ...edited.document, settings: contours.settings }, selection: withRenamedPanels(state.selection, contours.renamed), planEditHistory: [...state.planEditHistory, history].slice(-EDIT_HISTORY) };
    }
    case 'draw': {
      if (state.busy) return state;
      const { drawing: _, primitive: _primitive, editOperation: _operation, editContour: _contour, modifyTool: _modify, stairPick: _stair, ...rest } = state.view;
      const view = { ...rest, drawSession: (rest.drawSession ?? 0) + 1 };
      if (!action.category) return { ...state, view };
      // Drawing is shown on the plan, and needs one even if nothing was ever imported.
      const { document } = state;
      const started = document.settings.geometry ? state : { ...state, dirty: true, document: { ...document, settings: { ...document.settings, geometry: emptyGeometry(document.settings.building) } } };
      return { ...started, selection: undefined, activeStage: state.activeStage === 'model' ? 'structuring' : state.activeStage, view: { ...view, mode: 'plan', drawing: action.category } };
    }
    case 'create-object': {
      if (state.busy) return state;
      validateStructuralContour(action.object);
      const { settings } = state.document;
      if(action.object.role==='slabs'&&existingSlabContour(settings,action.object.points))return reduceWorkspace(state,{type:'log',level:'error',message:'Ya existe una losa con ese contorno.',time:new Date().toLocaleTimeString()});
      const planEdits = { ...settings.planEdits, created: [...settings.planEdits.created, action.object] };
      const withEdits = withPlanEdits(settings.geometry?state:{...state,document:{...state.document,settings:{...settings,geometry:emptyGeometry(settings.building)}}}, planEdits);
      const refused = newImmediateError(settings, withEdits.document.settings);
      if (refused) return reduceWorkspace(state, { type: 'log', level: 'error', message: refused, time: new Date().toLocaleTimeString() });
      const prepared={...withEdits.document.settings,building:withLayerFor(settings.building,action.object.role)};
      const document={...withEdits.document,settings:action.object.role==='slabs'?activateSlabContour(prepared,action.object.points):prepared};
      const panel=action.object.role==='slabs'?planPanels(document.settings).find(p=>p.sourceHandle===action.object.handle):undefined;
      const selection:Selection=panel?{kind:'slab',id:panel.id}:{kind:'object',handle:action.object.handle};
      const history=action.object.role==='slabs'?{kind:'entities' as const,snapshot:editorSnapshot(settings),sections:['geometry'] as const}:settings.planEdits;
      return {...withEdits,document,selection,planEditHistory:[...state.planEditHistory,history].slice(-EDIT_HISTORY)};
    }
    case 'keep-detected-slabs': {
      if (state.busy || !action.objects.length) return state;
      const { settings } = state.document;
      const prepared = withDetectedSlabContours(settings, action.objects);
      const withEdits = withPlanEdits(state, prepared.planEdits);
      const history = { kind: 'entities' as const, snapshot: editorSnapshot(settings), sections: ['geometry'] as const };
      return { ...withEdits, document: { ...withEdits.document, settings: prepared }, planEditHistory: [...state.planEditHistory, history].slice(-EDIT_HISTORY) };
    }
    case 'redo-plan-edit': {
      const next=state.planRedoHistory?.at(-1);if(state.busy||!next)return state;
      const revisions={...state.document.revisions};for(const section of next.sections)revisions[section]+=1;
      return {...state,dirty:true,planRedoHistory:state.planRedoHistory!.slice(0,-1),planEditHistory:[...state.planEditHistory,{kind:'entities',snapshot:counterSnapshot(state.document.settings,next.snapshot),sections:next.sections}],document:{...state.document,settings:restoreEditorSnapshot(state.document.settings,next.snapshot),revisions}};
    }
    case 'undo-plan-edit': {
      const previous = state.planEditHistory.at(-1);
      if (state.busy || !previous) return state;
      if('kind' in previous){
        const revisions={...state.document.revisions};for(const section of new Set(previous.sections))revisions[section]+=1;
        return {...state,dirty:true,document:{...state.document,settings:restoreEditorSnapshot(state.document.settings,previous.snapshot),revisions},planEditHistory:state.planEditHistory.slice(0,-1),planRedoHistory:[...(state.planRedoHistory??[]),{kind:'entities',snapshot:counterSnapshot(state.document.settings,previous.snapshot),sections:previous.sections}]};
      }
      return { ...withPlanEdits(state, previous), planEditHistory: state.planEditHistory.slice(0, -1),planRedoHistory:[...(state.planRedoHistory??[]),{kind:'entities',snapshot:editorSnapshot(state.document.settings),sections:['geometry']}] };
    }
    case 'apply-import': {
      if(state.busy)return state;
      const document=createProjectDocument(freshGeometryImport(state.document.settings,action.geometry));
      return {...initialWorkspaceState(document,state.preferences),dirty:true,...(state.filePath?{filePath:state.filePath}:{})};
    }
    case 'resume': {
      const { resumable: _, ...rest } = state;
      return { ...rest, projectOpen: true };
    }
    case 'dialog': {
      const { dialog: _, ...rest } = state;
      return action.dialog ? { ...rest, dialog: action.dialog } : rest;
    }
  }
}

/** Redo is discarded only after an accepted document edit, never by selection or preview. */
export function workspaceReducer(state:WorkspaceState,action:WorkspaceAction):WorkspaceState{
 if(action.type==='plan-edits'&&state.view.lockedLayers?.length){const lockedLayers=new Set(state.view.lockedLayers),locked=planObjectsForPolicy(state.document.settings).filter(o=>lockedLayers.has(o.layer));
  // The first edit of each exact category and key, as find would give; and the drawn handles, in sets.
  const firstEdit=(edits:PlanEdits['edits'])=>{const index=new Map<string,PlanEdits['edits'][number]>();for(const e of edits){const k=`${e.category}\u0000${e.key}`;if(!index.has(k))index.set(k,e);}return (o:{category:string;key:string})=>index.get(`${o.category}\u0000${o.key}`);};
  const proposed=firstEdit(action.planEdits.edits),current=firstEdit(state.document.settings.planEdits.edits),wasDrawn=new Set(state.document.settings.planEdits.created.map(c=>c.handle)),staysDrawn=new Set(action.planEdits.created.map(c=>c.handle));
  if(locked.some(o=>JSON.stringify(proposed(o.edit))!==JSON.stringify(current(o.edit))||wasDrawn.has(o.handle)&&!staysDrawn.has(o.handle)))return state;}
 let next=reduceWorkspace(state,action);
 // What is drawn on one level only: the object stays one object, with that storey.
 if(action.type==='create-object'&&next!==state&&action.object.role==='parapets'){const roof=analysisLevels(next.document.settings,next.document.settings.building.levels).at(-1)?.id;if(roof)next={...next,document:{...next.document,settings:{...next.document.settings,objectLevels:{...next.document.settings.objectLevels,[action.object.handle]:{base:roof,top:roof}}}}};}
 else if(action.type==='create-object'&&next!==state&&state.view.drawOnLevel){const level=state.view.levelId??state.document.settings.building.levels[0]?.id;if(level)next={...next,document:{...next.document,settings:{...next.document.settings,objectLevels:{...next.document.settings.objectLevels,[action.object.handle]:{base:level,top:level}}}}};}
 // An edit that moved a host carries the ends tied to it, in the same undoable change.
 if(next!==state&&next.document.settings.planEdits!==state.document.settings.planEdits&&next.document.settings.objectRelations?.length){const settings=action.type==='undo-plan-edit'||action.type==='redo-plan-edit'?rebasedRelations(next.document.settings):followRelations(next.document.settings);if(settings!==next.document.settings)next={...next,document:{...next.document,settings}};}
 if(next!==state&&next.document.settings.planEdits.created!==state.document.settings.planEdits.created){const ids=new Set(state.document.settings.planEdits.created.map(o=>o.handle));let settings=next.document.settings;for(const entity of settings.planEdits.created.filter(o=>!ids.has(o.handle))){// Drawn now: an assignment left by a deleted object of the same handle is not its own; restored, it keeps its own.
  const catalog=drawingLayers(settings),own=(action.type==='create-object'?undefined:catalog.assignments[entity.handle])??entity.layer;
  // Drawn with no layer chosen (the current one, 0): on the one its role is read from.
  const name=own??(catalog.current==='0'?roleDrawingLayer(settings,entity.role):undefined)??catalog.current;settings=assignDrawingLayer(withDrawingLayer(settings,name),[entity.handle],name);}next={...next,document:{...next.document,settings}};}
 const beforeSettings=state.document.settings,afterSettings=next.document.settings;
 const bindingsChanged=(before:Readonly<Record<string,string>>|undefined,after:Readonly<Record<string,string>>|undefined)=>before!==after&&(Object.keys(before??{}).length>0||Object.keys(after??{}).length>0);
 const policyChanged=beforeSettings.geometry!==afterSettings.geometry||beforeSettings.planEdits!==afterSettings.planEdits||bindingsChanged(beforeSettings.drawingLayers?.assignments,afterSettings.drawingLayers?.assignments)||bindingsChanged(beforeSettings.drawingLayers?.aliases,afterSettings.drawingLayers?.aliases);
 if(policyChanged&&state.view.lockedLayers?.length&&action.type!=='load'&&action.type!=='apply-import'){
  const lockedLayers=new Set(state.view.lockedLayers),before=planObjectsForPolicy(state.document.settings).filter(o=>lockedLayers.has(o.layer)),after=planObjectsForPolicy(next.document.settings);
  const afterOf=new Map<string,(typeof after)[number]>();for(const c of after)if(!afterOf.has(c.handle))afterOf.set(c.handle,c);const beforeHandles=new Set(before.map(c=>c.handle));
  if(before.some(o=>{const changed=afterOf.get(o.handle);return !changed||JSON.stringify([o.points,o.name,o.excluded])!==JSON.stringify([changed.points,changed.name,changed.excluded])||(o.layer!==changed.layer&&drawingLayers(next.document.settings).layers.find(l=>l.name===(next.document.settings.drawingLayers?.aliases?.[o.layer]??o.layer))?.locked===true);})||after.some(o=>lockedLayers.has(o.layer)&&!beforeHandles.has(o.handle)))return state;
 }
 if(next.document.settings.drawingLayers!==state.document.settings.drawingLayers&&JSON.stringify(layerView(next.document.settings))!==JSON.stringify(layerView(state.document.settings)))next={...next,view:{...next.view,...layerView(next.document.settings)}};
 // Any new undoable step (a reference, an opening, a level…) also makes the redo stale, not only plan edits.
 const newStep=next.planEditHistory!==state.planEditHistory&&next.planEditHistory.at(-1)!==state.planEditHistory.at(-1);
 return action.type!=='undo-plan-edit'&&action.type!=='redo-plan-edit'&&(newStep||afterSettings.deletedSlabPanels!==beforeSettings.deletedSlabPanels||afterSettings.planEdits!==beforeSettings.planEdits||afterSettings.building.typicalFloor.slabAssignments!==beforeSettings.building.typicalFloor.slabAssignments)?{...next,planRedoHistory:[]}:next;
}

export interface WorkspaceStore {
  readonly events:EventSource<WorkspaceEvents>;
  getState(): WorkspaceState;
  dispatch(action: WorkspaceAction): void;
  subscribe(listener: () => void): () => void;
  subscribeInputs(sections:readonly InputSection[],listener:(change:WorkspaceEvents['inputs-changed'])=>void):()=>void;
  subscribeSelector<T>(select:(state:WorkspaceState)=>T,listener:()=>void,equal?:(a:T,b:T)=>boolean):()=>void;
}

/** Synchronous store: the coordinator reads the document committed by the previous job immediately. */
export function createWorkspaceStore(settings: ProjectSettings, restored?: ProjectDocument, preferences: Preferences = DEFAULT_PREFERENCES, projectOpen = true): WorkspaceStore {
  let state: WorkspaceState = { ...initialWorkspaceState(restored ?? createProjectDocument(settings), preferences, projectOpen), ...(restored && !projectOpen ? { resumable: true } : {}) };
  const listeners = new Set<() => void>();
  const events=new TypedEvents<WorkspaceEvents>();
  const pending:WorkspaceAction[]=[];let dispatching=false;
  // Nested subscriber commands run after the current notification batch, in order.
  const commit=(action:WorkspaceAction)=>{
      const next = workspaceReducer(state, action);
      if (next === state) return;
      const previous=state;
      state = next;
      if(next.document!==previous.document){
        const sections=(action.type==='load'||action.type==='apply-import')?[...INPUT_SECTIONS]:INPUT_SECTIONS.filter(section=>next.document.revisions[section]!==previous.document.revisions[section]);
        const jobs=(Object.keys(JOBS) as JobId[]).filter(id=>next.document.jobs[id]!==previous.document.jobs[id]);
        if(action.type==='load'||action.type==='apply-import')events.emit('document-replaced',{document:next.document});
        if(sections.length)events.emit('inputs-changed',{sections});
        if(jobs.length)events.emit('results-changed',{jobs});
        const affected=action.type==='load'?Object.keys(JOBS) as JobId[]:affectedJobs(sections,jobs);
        if(affected.length)events.emit('jobs-affected',{jobs:affected});
        events.emit('document-changed',{document:next.document});
      }
      for (const listener of [...listeners]) listener();
  };
  return {
    events,
    getState: () => state,
    dispatch(action){
      pending.push(action);if(dispatching)return;
      dispatching=true;
      try{while(pending.length)commit(pending.shift()!);}
      finally{dispatching=false;pending.length=0;}
    },
    subscribeInputs(sections,listener){return events.subscribe('inputs-changed',change=>{if(change.sections.some(section=>sections.includes(section)))listener(change);});},
    subscribeSelector(select,listener,equal=Object.is){
      let selected=select(state);
      const notify=()=>{const next=select(state);if(!equal(selected,next)){selected=next;listener();}};
      listeners.add(notify);return ()=>{listeners.delete(notify);};
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
