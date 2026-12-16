import {PUSHOVER_RESULT_VERSION,STRUCTURAL_MODEL_RESULT_VERSION,TIME_HISTORY_RESULT_VERSION} from '../../shared/contracts.js';
import { stairModelInputs } from './stairs.js';
import { directionsWithoutDesign } from './seismicCombinations.js';
import { casesToRun } from './analysisCases.js';
import {BUILDING_STRUCTURING_RESULT_VERSION,BUILDING_VERIFICATION_RESULT_VERSION} from '@app-alba/building-analysis/result-version';
import type { AutoCadSelectorInput } from '../../shared/contracts.js';
import { validateMaterialCatalog } from '@app-alba/structural-core/materials/MaterialCatalog';
import {pendingSlabPanels,planPanels} from './slabPanels.js';
import {pendingLintelDepths} from './objectHeights.js';
import { missingGeometry, planObjects } from './geometry.js';
import { planErrors } from './planValidation.js';
import {INPUT_SECTIONS} from './ProjectDocument.js';
import type { InputSection, JobId, ProjectDocument, ProjectSettings, JobRecords, Revisions } from './ProjectDocument.js';
import type { DialogId } from './workspaceStore.js';
import { applicableModules, moduleEvidence, projectStages } from './modules/registry.js';
import { frameSectionProblems, hasFrames } from './objectMaterials.js';
/** Something a job lacks, and where the engineer provides it. */
export interface Requirement {
    label: string;
    /** The window that sets it, the slab panel or object to select, or the type of object to draw. */
    fix: DialogId | { slab: string } | { object: string } | { draw: string };
    /** Something drawn that is wrong, not something still to be provided. */
    problem?: boolean;
    /** One of many alike: what all of them lack, and this one's name; said once for all, with their names. */
    group?: { what: string; one: string; name: string };
}

/**
 * What a step lacks as it is said: the many alike once, with their names in order («definir el peralte de 30
 * dinteles: D1, D2, …»), each of the rest as it is.
 */
export function missingText(missing: readonly Requirement[]): string {
  const groups = new Map<string, { one: string; names: string[] }>(), single: string[] = [];
  for (const item of missing) {
    if (!item.group) { single.push(item.label); continue; }
    const group = groups.get(item.group.what) ?? { one: item.group.one, names: [] };
    group.names.push(item.group.name); groups.set(item.group.what, group);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [...single, ...[...groups].map(([what, { one, names }]) => `${names.length === 1 ? one : what.replace('{n}', String(names.length))}: ${names.sort(byName).join(', ')}`)].join('; ');
}
/** What a job reads and which jobs must be current before it runs. */
export interface JobSpec {
    resultVersion?:string;
    id: JobId;
    label: string;
    inputs: readonly InputSection[];
    upstream: readonly JobId[];
    /**
     * Design checks whose results this job reports, without computing from them: upstream only while the project
     * has their module (the E.070 checks in a project with masonry), absent from any other.
     */
    evidence?: readonly JobId[];
    /** What is missing and where to set it; empty when the job can run. */
    requirements(settings: ProjectSettings): Requirement[];
    /** The same, by name. */
    validate(settings: ProjectSettings): string[];
    /** Interactive jobs run from their own window, never from the automatic flow. */
    interactive?: boolean;
}
const needs = (fix: Requirement['fix']) => (label: string): Requirement => ({ label, fix });
/**
 * The plan is the engineer's to draw or to import: walls each way, drawn, or the layer an import reads them from.
 */
function structuralGeometryInputs(settings: ProjectSettings): Requirement[] {
    const { building } = settings;
    const walls = settings.geometry ? planObjects(settings).filter((object) => object.category === 'wall' && !object.excluded) : [];
    const sources = building.typicalFloor.sources;
    const lacks = (direction: 'x' | 'y') => !walls.some((wall) => wall.direction === direction) && !(direction === 'x' ? sources.wallsX : sources.wallsY).values.length;
    return [
        ...(lacks('x') ? ['Muros en X: dibújalos en la planta o impórtalos'] : []).map(needs({ draw: 'wall' })),
        ...(lacks('y') ? ['Muros en Y: dibújalos en la planta o impórtalos'] : []).map(needs({ draw: 'wall' })),
        // An import that no longer has a layer the project reads.
        ...(settings.geometry ? missingGeometry(settings) : []).map(needs('import')),
        ...(building.levels.length ? [] : ['Niveles']).map(needs('levels')),
        ...geometryProblems(settings),
    ];
}
/** What is wrong with the plan: no step that follows may read it until it is put right. */
function geometryProblems(settings: ProjectSettings): Requirement[] {
    return planErrors(settings).map(({ handle, category, message }) => {
        const panel = category === 'slab' ? planPanels(settings).find((item) => item.sourceHandle === handle) : undefined;
        return { label: message, fix: panel ? { slab: panel.id } : { object: handle }, problem: true };
    });
}
function geometryInputs(settings:ProjectSettings):Requirement[]{
 return [
  ...structuralGeometryInputs(settings),
  ...frameSectionProblems(settings).map(({handle,label})=>({label,fix:{object:handle}})),
  ...pendingSlabPanels(settings).map(panel=>({...needs({slab:panel.id})(panel.requirement),group:{what:'definir régimen y espesor de {n} losas',one:'definir régimen y espesor de la losa',name:panel.label}})),
  ...pendingLintelDepths(settings).map(({handle,name,requirement})=>({...needs({object:handle})(requirement),group:{what:'definir el peralte de {n} dinteles',one:'definir el peralte del dintel',name}})),
  ...validateMaterialCatalog(settings.materials).map(needs('materials')),
 ];
}
function projectInputs(settings: ProjectSettings): Requirement[] {
    const sources = settings.building.typicalFloor.sources;
    const single = (source: AutoCadSelectorInput | undefined, label: string) => source?.type === 'layer' && source.values.length === 1 ? [] : [`${label}: una capa`];
    return [
        ...geometryInputs(settings),
        ...[...single(sources.wallsX, 'Muros X'), ...single(sources.wallsY, 'Muros Y'), ...single(sources.lintels, 'Dinteles'), ...single(sources.columns, 'Columnas')].map(needs('import')),
        ...(settings.id.trim() ? [] : ['Nombre del proyecto']).map(needs('project')),
    ].filter((item, index, all) => all.findIndex((other) => other.label === item.label) === index);
}
const job = (spec: Omit<JobSpec, 'validate'>): JobSpec => ({ ...spec, validate: (settings) => spec.requirements(settings).map((item) => item.label) });
export const JOBS: Readonly<Record<JobId, JobSpec>> = {
    'local-shear':job({id:'local-shear',label:'Verificación de corte',resultVersion:'building-shear/3',inputs:['geometry','materials','loads','seismic','analysis','cracking','elastic-forces','combinations'],upstream:['metering','verification','analysis'],
      // The walls of each direction are checked with the combinations the engineer marked for it.
      requirements:settings=>directionsWithoutDesign(settings).map(direction=>({label:`Combinación de diseño de los muros ${direction.toUpperCase()}`,fix:'seismic-combinations' as const}))}),
    geometry:job({id:'geometry',label:'Modelo',inputs:['geometry'],upstream:[],requirements:structuralGeometryInputs}),
    // Weights and tributary loads come from the plan, its materials and loads; no design check precedes them.
    metering:job({id:'metering',label:'Metrados',resultVersion:BUILDING_VERIFICATION_RESULT_VERSION,inputs:['geometry','materials','loads','seismic'],upstream:['geometry'],requirements:geometryInputs}),
    // Materials: a concrete placa counts in the density with Ec/Em (E.070 7.1.2b).
    structuring:job({id:'structuring',label:'Densidad de muros',resultVersion:BUILDING_STRUCTURING_RESULT_VERSION,inputs:['geometry','seismic','materials'],upstream:['geometry'],requirements:structuralGeometryInputs}),
    verification: job({
        id: 'verification',
        resultVersion:BUILDING_VERIFICATION_RESULT_VERSION,
        label: 'Verificación axial',
        inputs: ['geometry', 'materials', 'loads', 'seismic'],
        upstream: ['metering'],
        requirements: geometryInputs,
    }),
    // The model reads the metered masses (centres of mass), nothing of the axial check.
    model: job({resultVersion:STRUCTURAL_MODEL_RESULT_VERSION, id: 'model', label: 'Modelo estructural', inputs: ['project', 'geometry', 'materials', 'modeling'], upstream: ['metering'],
      // Frames are outside the independent-walls centre of rigidity: the unit loads of OpenSees take them in.
      // So are the stairs that are part of the structure.
      requirements: (settings) => [...projectInputs(settings), ...((hasFrames(settings) || stairModelInputs(settings).length) && settings.seismic.rigidity?.method !== 'unit-loads'
        ? [needs('analysis')(`Centro de rigidez por cargas unitarias (hay ${hasFrames(settings) ? 'pórticos' : 'escaleras en el modelo'})`)] : [])] }),
    analysis: job({
        id: 'analysis',
        label: 'Análisis sísmico E.030',
        // Ap reaches the project workflow through its axial density check.
        inputs: ['project', 'geometry', 'materials', 'modeling', 'loads', 'seismic', 'analysis', 'system'],
        upstream: ['metering', 'model'],
        // Solving writes nothing, except the model file ETABS keeps.
        requirements: (settings) => [
            ...projectInputs(settings),
            ...(settings.engines.length ? [] : ['Motor de análisis']).map(needs('analysis')),
            ...(casesToRun(settings).length ? [] : [{ label: 'Un caso de análisis para ejecutar', fix: 'analysis-cases' as const }]),
        ],
    }),
    // Complementary (E.030 46.1): run on request, outside the flow, from the model and its masses alone.
    'time-history': job({
        id: 'time-history',
        label: 'Tiempo-historia lineal',
        resultVersion: TIME_HISTORY_RESULT_VERSION,
        inputs: ['project', 'geometry', 'materials', 'modeling', 'loads', 'seismic', 'time-history', 'system'],
        upstream: ['metering', 'model'],
        requirements: (settings) => [
            ...projectInputs(settings),
            ...(settings.timeHistory?.pairs.length ? [] : ['Registros sísmicos']).map(needs('time-history')),
        ],
    }),
    // Complementary: run on request, outside the flow, from the model and the shear verification of its walls.
    pushover: job({
        id: 'pushover',
        label: 'Pushover',
        resultVersion: PUSHOVER_RESULT_VERSION,
        inputs: ['project', 'geometry', 'materials', 'modeling', 'loads', 'seismic', 'system'],
        upstream: ['model', 'analysis', 'local-shear'],
        requirements: (settings) => projectInputs(settings),
    }),
    confinement: job({
        id: 'confinement',
        label: 'Diseño de confinamientos',
        inputs: ['design', 'materials', 'soil'],
        upstream: ['analysis','local-shear'],
        requirements: () => [],
        interactive: true,
    }),
    documentation: job({
        id: 'documentation',
        label: 'Documentación',
        // Publishes a finished analysis: everything it computed arrives through that upstream job.
        // Files are written in the selected units, so a unit change regenerates only them.
        inputs: ['project', 'documents', 'units', 'presentation'],
        upstream: ['analysis'],
        requirements: (settings) => [
            ...projectInputs(settings),
            ...(Object.values(settings.documentation).some(Boolean) ? [] : ['Contenido a generar']).map(needs('documentation')),
        ],
    }),
};
/** Execution order of the automatic flow. */
/** The automatic flow: the jobs of the stages in their order, as the modules bring them (modules/registry). */
export { FLOW_ORDER } from './modules/registry.js';
/** Reuse validity by immutable result set and input revisions. Presentation never
 * reevaluates jobs that do not consume it; upstream states are reused as well. */
interface ValiditySnapshot {revisions:Revisions;valid:ReadonlyMap<JobId,boolean>;kept:ReadonlyMap<JobId,boolean>;records:JobRecords}
const validityCache=new WeakMap<JobRecords,ValiditySnapshot>();
const jobIds=Object.keys(JOBS) as JobId[];
/** What a job of this project must find current: its upstream, and the evidence of the design modules the project has. */
export function jobUpstream(settings:ProjectSettings,id:JobId):readonly JobId[]{
 const spec=JOBS[id],evidence=[...spec.evidence??[],...moduleEvidence(id,applicableModules(settings))];
 if(!evidence.length)return spec.upstream;
 const present=new Set(projectStages(settings).map(stage=>stage.job));
 return [...spec.upstream,...evidence.filter(job=>present.has(job))];
}
function validity(document:ProjectDocument):ValiditySnapshot {
 const previous=validityCache.get(document.jobs);
 if(previous?.revisions===document.revisions)return previous;
 const valid=new Map<JobId,boolean>();
 const evaluate=(id:JobId):boolean=>{
  if(valid.has(id))return valid.get(id)!;
  const spec=JOBS[id],record=document.jobs[id],parents=jobUpstream(document.settings,id);
  const upstream=parents.map(parent=>evaluate(parent));
  let current:boolean;
  if(previous&&spec.inputs.every(section=>previous.revisions[section]===document.revisions[section])&&parents.every(parent=>previous.valid.get(parent)===valid.get(parent)))current=previous.valid.get(id)??false;
  else current=!!record&&(!spec.resultVersion||(record.data as {calculationVersion?:string}).calculationVersion===spec.resultVersion)&&spec.inputs.every(section=>record.inputs[section]===document.revisions[section])&&parents.every((parent,i)=>upstream[i]&&record.upstream[parent]===document.jobs[parent]?.runId);
  valid.set(id,current);return current;
 };
 // Results stay shown until they are run again: a change of data only makes them out of date (valid above), never
 // hides them. Only a run replaces them, and a run of what they come from leaves them without their source.
 const kept=new Map<JobId,boolean>();
 const keep=(id:JobId):boolean=>{
  if(kept.has(id))return kept.get(id)!;
  const spec=JOBS[id],record=document.jobs[id],parents=jobUpstream(document.settings,id);
  const shown=!!record&&(!spec.resultVersion||(record.data as {calculationVersion?:string}).calculationVersion===spec.resultVersion)&&parents.every(parent=>keep(parent)&&record.upstream[parent]===document.jobs[parent]?.runId);
  kept.set(id,shown);return shown;
 };
 for(const id of jobIds){evaluate(id);keep(id);}
 const unchanged=previous&&jobIds.every(id=>kept.get(id)===previous.kept.get(id));
 const records=unchanged?previous.records:Object.fromEntries(jobIds.filter(id=>kept.get(id)).map(id=>[id,document.jobs[id]])) as JobRecords;
 const snapshot={revisions:document.revisions,valid,kept,records};validityCache.set(document.jobs,snapshot);return snapshot;
}
/** True when the job has current inputs and current upstream results. */
export function isJobCurrent(document:ProjectDocument,id:JobId):boolean{return validity(document).valid.get(id)??false;}
/** The results shown: each job's last run, until it or what it comes from runs again; out of date or not (isJobCurrent). */
export function currentJobRecords(document:ProjectDocument):JobRecords{return validity(document).records;}
/** The results still current, out-of-date ones left out: what may be published, as a calculation report is. */
const upToDateCache=new WeakMap<ReturnType<typeof validity>,JobRecords>();
export function upToDateJobRecords(document:ProjectDocument):JobRecords{
 const snapshot=validity(document),cached=upToDateCache.get(snapshot);if(cached)return cached;
 const records=Object.fromEntries(Object.entries(snapshot.records).filter(([id])=>snapshot.valid.get(id as JobId))) as JobRecords;
 upToDateCache.set(snapshot,records);return records;
}

/** Validates committed inputs only; modal drafts still use the uncached JobSpec API. */
const requirementCache=new WeakMap<JobRecords,Map<JobId,{revisions:Revisions;value:Requirement[]}>>();
const requirementSections=INPUT_SECTIONS.filter(section=>section!=='presentation'&&section!=='units');
export function jobRequirements(document:ProjectDocument,id:JobId):Requirement[]{
 let entries=requirementCache.get(document.jobs);if(!entries){entries=new Map();requirementCache.set(document.jobs,entries);}
 const previous=entries.get(id);
 if(previous&&requirementSections.every(section=>previous.revisions[section]===document.revisions[section]))return previous.value;
 const value=JOBS[id].requirements(document.settings);entries.set(id,{revisions:document.revisions,value});return value;
}

/** The dependency graph decides which existing jobs a change can affect. */
export function affectedJobs(sections:readonly InputSection[],changedResults:readonly JobId[]=[]):readonly JobId[]{
 const affected=new Set<JobId>(changedResults);
 for(const id of jobIds)if(JOBS[id].inputs.some(section=>sections.includes(section)))affected.add(id);
 let size=-1;while(size!==affected.size){size=affected.size;for(const id of jobIds)if([...JOBS[id].upstream,...JOBS[id].evidence??[],...moduleEvidence(id)].some(parent=>affected.has(parent)))affected.add(id);}
 return jobIds.filter(id=>affected.has(id));
}
