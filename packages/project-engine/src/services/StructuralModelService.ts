import {STRUCTURAL_MODEL_RESULT_VERSION} from '../shared/contracts.js';
import {buildingMassProperties} from '@app-alba/analysis-core';
import {withSpatialModelReferences} from '@app-alba/structural-core/assembly/SpatialModelLoads';
import type {PreparedBuildingLoadsProvider} from './BuildingVerificationService.js';
import {CenterOfRigidityService} from '@app-alba/structural-core/seismic/CenterOfRigidityService';
import {UnitLoadRigidityService,type RigiditySolver} from '@app-alba/structural-core/seismic/UnitLoadRigidityService';
import {condensedDiaphragmStiffness,diaphragmStiffness} from '@app-alba/structural-core/seismic/DiaphragmStiffness';
import {withDiaphragmMasses} from '@app-alba/structural-core/seismic/DiaphragmMass';
import type {SpatialStructuralModel} from '@app-alba/structural-core/domain/types';
import { randomUUID } from 'node:crypto';
import { ProjectAnalysisWorkflow, buildingProjectModelOptions, projectRealSections, projectSectionEntries, ProjectGeometrySnapshot as CadGeometrySnapshot, type ComputedProjectModel, type TorsionSolver } from '@app-alba/structural-analysis/project';
import type { DiaphragmStiffnessResult, StructuralModelRequest, StructuralModelReference, StructuralModelResult } from '../shared/contracts.js';
import { modelGraph, modelLintelSections, modelWallSummary } from './ProjectModelSummary.js';
/** Geometry frozen when the model was prepared; later steps never read the live drawing. */
export type CadGeometrySource = CadGeometrySnapshot;
export interface PreparedModelProvider {
    require(input: StructuralModelReference): {
        query: CadGeometrySnapshot;
        prepared: ComputedProjectModel;
    };
}
interface ModelSnapshot {
    id: string;
    key: string;
    geometryKey:string;
    query: CadGeometrySnapshot;
    prepared: ComputedProjectModel;
}
/** Owns one prepared snapshot and its CR. The optional numerical solver is injected by the host. */
export class StructuralModelService {
    private readonly unitRigidity:UnitLoadRigidityService|undefined;
    constructor(private readonly rigiditySolver?:RigiditySolver,private readonly loads?:PreparedBuildingLoadsProvider,private readonly torsion?:TorsionSolver){this.unitRigidity=rigiditySolver?new UnitLoadRigidityService(rigiditySolver):undefined;}
    private current: ModelSnapshot | undefined;
    private geometryKey(input: StructuralModelRequest) { const p = buildingProjectModelOptions(input.settings); const {slabAssignments:_,slab:legacySlab,...geometryOnly}=p.geometry;const geometry={...geometryOnly,...(p.geometry.sill?{slab:legacySlab}:{})}; return JSON.stringify({rigidity:input.settings.seismic?.rigidity??{method:'approximate',endCondition:'cantilever'}, id: p.id, modeling: p.modeling, geometry, masonry: p.materials.masonry, concrete: p.materials.concrete, objects: p.materials.objects, frames: p.materials.frames, drawing: input.geometry.layers, tags: input.geometry.tags }); }
    private key(input:StructuralModelRequest){return JSON.stringify([this.geometryKey(input),input.loadsPreparationId??null]);}
    isAvailable(input: StructuralModelReference): boolean { try {
        return !!this.current && this.current.id === input.preparationId && this.current.key === this.key(input);
    }
    catch {
        return false;
    } }
    require(input: StructuralModelReference): ModelSnapshot { if (!this.isAvailable(input))
        throw new Error('El modelo preparado no está disponible o no corresponde a la configuración actual. Ejecuta Modelo estructural.'); return this.current!; }
    /**
     * The condensed stiffness of the diaphragms of the model in memory, from the flexibility the unit loads measure:
     * the same run as the centre of rigidity when the model step used them, otherwise one run now, whatever that
     * option says. It depends on the model alone, not on the seismic analysis.
     */
    async diaphragmStiffness(input: StructuralModelReference): Promise<DiaphragmStiffnessResult> {
        const { prepared } = this.require(input);
        if (!this.unitRigidity) throw new Error('Configura el ejecutor OpenSees para el análisis unitario.');
        const flexibility = await this.unitRigidity.diaphragmFlexibility(prepared.model);
        const matrix = (dof: 'ux' | 'uy' | 'rz') => condensedDiaphragmStiffness(flexibility, dof).matrix;
        return { levelIds: flexibility.levelIds, full: diaphragmStiffness(flexibility), lateralX: matrix('ux'), lateralY: matrix('uy'), torsional: matrix('rz'), flexibility: flexibility.matrix };
    }
    /** The model in memory with the seismic mass of each diaphragm, from the weights its step prepared. */
    massiveModel(input: StructuralModelReference): SpatialStructuralModel {
        const { prepared } = this.require(input);
        if (!prepared.mass) throw new Error('El modelo no tiene los pesos de los niveles: ejecuta Metrados y Generación del modelo estructural.');
        return withDiaphragmMasses(prepared.model, prepared.mass.levels.map((level) => ({ id: level.id, ...level.result })));
    }
    async prepare(input: StructuralModelRequest, progress: (message: string) => void): Promise<StructuralModelResult> {
        const previous=this.current;
        this.current = undefined;
        const options = buildingProjectModelOptions(input.settings), key = this.key(input);
        const frozen = CadGeometrySnapshot.fromDocument(input.geometry);
        const geometryKey=this.geometryKey(input);
        const snapshot = { id: randomUUID(), key,geometryKey, query: frozen, prepared:previous?.geometryKey===geometryKey?{...previous.prepared}:await ProjectAnalysisWorkflow.computeModel(frozen, options, progress, this.torsion) };
        const prepared:ComputedProjectModel=snapshot.prepared;
        if(this.loads){
          const weights=this.loads.require({input:input.settings.building,geometry:input.geometry,...(input.loadsPreparationId?{preparationId:input.loadsPreparationId}:{})});
          progress('Calculando centros de masa con los pesos preparados');
          prepared.mass=buildingMassProperties(weights.mass);
          prepared.levels=prepared.levels.map((level,i)=>({...level,centerOfMass:prepared.mass!.levels[i]!.result.centerOfMass}));
          prepared.model=withSpatialModelReferences(prepared.model,prepared.levels.map(level=>({...level,centerOfMass:{x:level.centerOfMass.x+prepared.placement.translation.x,y:level.centerOfMass.y+prepared.placement.translation.y}})),prepared.source.input.geometryTolerance??1e-8);
        }
        const rigidity=input.settings.seismic?.rigidity??{endCondition:'cantilever' as const};
        progress('Calculando centro de rigidez');
        if(rigidity.method==='unit-loads'){
          if(!this.rigiditySolver)throw new Error('Configura el ejecutor OpenSees para el análisis unitario.');
          prepared.rigidity=await this.unitRigidity!.calculate(prepared.model);
        }else prepared.rigidity=CenterOfRigidityService.calculate(prepared.model,rigidity);
        this.current = snapshot;
        const p = snapshot.prepared, m = p.model, real = projectRealSections(p.source);
        const translation=p.placement.translation;
        const point=(value:{x:number;y:number})=>({x:value.x-translation.x,y:value.y-translation.y});
        const rigidityInPlan={...prepared.rigidity!,walls:prepared.rigidity!.walls.map(wall=>({...wall,...point(wall)})),levels:prepared.rigidity!.levels.map(level=>({...level,centerOfRigidity:point(level.centerOfRigidity),centerOfMass:point(level.centerOfMass),...(level.reference?{reference:point(level.reference)}:{})}))};
        return {calculationVersion:STRUCTURAL_MODEL_RESULT_VERSION,rigidity:rigidityInPlan, preparationId: snapshot.id, modelId: m.id, generatedAt: new Date().toISOString(), levels: p.levels.map(l => ({ id: l.id, elevation: l.elevation,...(prepared.mass?{centerOfMass:{...l.centerOfMass}}:{}) })), walls: modelWallSummary(m, p.placement.translation), graph: modelGraph(m, p.placement.translation), sections: projectSectionEntries(options, p.source).map(({ tag, direction, polygon, centroid, properties }) => ({ tag, direction, polygon: polygon.map(({ x, y }) => ({ x, y })), centroid: { x: centroid.x, y: centroid.y }, properties: { area: properties.area, as2: properties.as2, as3: properties.as3, i22: properties.i22, i33: properties.i33, torsion: properties.torsion }, ...(real.has(tag) ? { real: real.get(tag)! } : {}) })), lintelSections: modelLintelSections(m), counts: { nodes: m.nodes.length, walls: m.wallPiers.length, lintels: m.lintels.length, rigidArms: m.rigidArms.length }, warnings: [...p.audit.warnings] };
    }
}
