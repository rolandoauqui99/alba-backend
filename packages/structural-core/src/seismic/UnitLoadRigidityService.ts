import type { SpatialStructuralModel, SpatialStaticAnalysisResult, SpatialNodalLoad } from '../domain/types.js';
import type { CenterOfRigidityResult } from './CenterOfRigidityService.js';
import { invertFlexibility, type DiaphragmFlexibility } from './DiaphragmStiffness.js';

/** Numerical port; the composition root chooses the concrete analysis runner. */
export interface RigiditySolver {
  analyzeUnitLoads?(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult>;
  analyze(model: SpatialStructuralModel): Promise<SpatialStaticAnalysisResult>;
}

/** Full-building flexibility, with the other diaphragms free in every independent case. */
export class UnitLoadRigidityService {
  private cached:{key:string;flexibility:DiaphragmFlexibility}|undefined;
  constructor(private readonly solver: RigiditySolver) {}

  /**
   * A unit load in ux, uy and rz of each master, one case each, and what every master does under it: the
   * flexibility of the diaphragms. Solved once per stiffness; the centre of rigidity and the condensed stiffness
   * both read it.
   */
  async diaphragmFlexibility(model: SpatialStructuralModel): Promise<DiaphragmFlexibility> {
    const key=rigidityStiffnessKey(model);
    if(this.cached?.key===key)return structuredClone(this.cached.flexibility);
    if (!model.floorConstraints.length) throw new Error('Se requieren diafragmas rígidos para el centro de rigidez.');
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    const loads: SpatialNodalLoad[] = [];
    const caseIds: string[] = [];
    for (const [i, floor] of model.floorConstraints.entries()) {
      if (!nodes.has(floor.masterNodeId)) throw new Error('Diafragma sin nodo de referencia.');
      for (const [j, [fx, fy, mz]] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]].entries()) {
        const caseId = `CR_${i}_${j}`;
        caseIds.push(caseId);
        loads.push({ caseId, nodeId: floor.masterNodeId, levelId: floor.levelId, fx: fx!, fy: fy!, mz: mz! });
      }
    }
    // Replace only loads, preserving the complete stiffness model and the caller's cases.
    const {modalSpectral:_modal,...staticModel}=model;
    const response = await (this.solver.analyzeUnitLoads?.bind(this.solver)??this.solver.analyze.bind(this.solver))({ ...staticModel, loadCaseIds: caseIds, loads });
    const columns = model.floorConstraints.flatMap((floor, i) => [0, 1, 2].map(j => {
      const matches = response.cases.filter(c => c.caseId === `CR_${i}_${j}`);
      const c = matches[0];
      if (matches.length !== 1 || !c?.converged || !Number.isFinite(c.equilibriumError) || c.equilibriumError > 1e-5) {
        throw new Error(`Análisis unitario inválido: ${floor.levelId}/${j}`);
      }
      return model.floorConstraints.flatMap(other => {
        const d = c.levels.find(level => level.levelId === other.levelId);
        if (!d || ![d.ux, d.uy, d.rz].every(Number.isFinite)) throw new Error('Respuesta unitaria incompleta.');
        return [d.ux, d.uy, d.rz];
      });
    }));
    const flexibility: DiaphragmFlexibility = { levelIds: model.floorConstraints.map(floor => floor.levelId), matrix: columns[0]!.map((_, r) => columns.map(column => column[r]!)) };
    this.cached={key,flexibility:structuredClone(flexibility)};
    return flexibility;
  }

  async calculate(model: SpatialStructuralModel): Promise<CenterOfRigidityResult> {
    const all = await this.diaphragmFlexibility(model);
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    const levels = model.floorConstraints.map((floor, i) => {
      const reference = nodes.get(floor.masterNodeId)!;
      // Each floor's own block: its master under the unit loads at itself, the other floors free.
      const flexibility = [0, 1, 2].map(r => [0, 1, 2].map(c => all.matrix[3 * i + r]![3 * i + c]!));
      const stiffnessMatrix = invertFlexibility(flexibility);
      const rz = flexibility[2]![2]!;
      const centerOfRigidity = {
        x: reference.x - flexibility[2]![1]! / rz,
        y: reference.y + flexibility[2]![0]! / rz,
      };
      if (!Object.values(centerOfRigidity).every(Number.isFinite)) throw new Error('Centro de rigidez no resuelto.');
      return {
        levelId: floor.levelId,
        kx: stiffnessMatrix[0]![0]!, ky: stiffnessMatrix[1]![1]!,
        reference: { x: reference.x, y: reference.y }, centerOfRigidity,
        centerOfMass: { x: reference.x, y: reference.y },
        deltaX: reference.x - centerOfRigidity.x, deltaY: reference.y - centerOfRigidity.y,
        flexibility, stiffnessMatrix,
      };
    });
    return { method: 'unit-loads', endCondition: 'full-model', walls: [], levels };
  }
}

/** Only elastic stiffness, boundary conditions and diaphragm reference geometry participate. */
export function rigidityStiffnessKey(model:SpatialStructuralModel):string {
 const material=(m:{elasticModulus:number;shearModulus:number})=>[m.elasticModulus,m.shearModulus];
 return JSON.stringify({
  nodes:model.nodes.map(n=>[n.id,n.x,n.y,n.z]),fixed:model.fixedNodeIds,
  floors:model.floorConstraints.map(f=>[f.levelId,f.masterNodeId,f.constrainedNodeIds,f.coupledDofs]),
  walls:model.wallPiers.map(p=>[p.id,p.startNodeId,p.endNodeId,p.direction,p.stiffnessFactor,p.outOfPlaneStiffnessRatio,p.section.area,p.section.bendingInertia,p.section.analysisShearArea??p.section.effectiveShearArea,p.section.analysisWeakAxis,material(p.section.material)]),
  arms:model.rigidArms.map(a=>[a.id,a.centerNodeId,a.faceNodeId,a.width,a.depth,a.stiffnessFactor,material(a.material)]),
  lintels:model.lintels.map(l=>[l.id,l.startNodeId,l.endNodeId,l.throughNodeIds??[],l.area,l.width,l.depth,l.bendingInertia,l.equivalentSection,l.releases,material(l.material)]),
  sills:model.sillFrames?.map(f=>[f.id,f.startNodeId,f.endNodeId,f.section,f.stiffnessFactor,f.releaseStart,f.releaseEnd,material(f.material)]),
  shells:model.shells?.panels.map(p=>[p.id,p.nodeIds,p.thickness,material(p.material)]),
  frames:model.frames?.map(f=>[f.id,f.startNodeId,f.endNodeId,f.section,f.angle,f.pinned,material(f.material)]),
 });
}
