import type {OpenSeesNativeSession} from 'opensees-ts';
import type {SpatialStructuralModel,SpatialStaticCaseResult,SpatialWallPierElement,WallStoryAction} from '@app-alba/structural-core/domain/types';
import type {ElementEndForces} from '@app-alba/structural-core/results/ElementForces';
import {wallCutActions,type ElementNodalForces,type NodalForce} from '@app-alba/structural-core/results/WallCutActions';
import {resultantError} from '@app-alba/structural-core/validation/ResultantError';
import {wallForceIndices,type OpenSees3DStaticArtifact} from './OpenSees3DModelAssembly.js';

/** Shared recovery: displacement-only services still check global equilibrium. */
export function recoverStaticCase(session:OpenSeesNativeSession,model:SpatialStructuralModel,artifact:OpenSees3DStaticArtifact,status:number,includeWallActions=true,levelIds?:readonly string[]):SpatialStaticCaseResult {
        session.ops.reactions();

        const nodes = new Map(model.nodes.map(node => [node.id, node]));
        const supportTags = model.fixedNodeIds.map(id => artifact.nodeTags.get(id)!);
        const reactions = session.query.nodeReactions(supportTags);
        const appliedResultant = appliedResultantFor(model, artifact.caseId);
        const baseReaction = model.fixedNodeIds.reduce((sum, nodeId) => {
          const tag = artifact.nodeTags.get(nodeId)!;
          const node = nodes.get(nodeId)!;
          const reaction = reactions[tag] ?? [];
          const rx = reaction[0] ?? 0;
          const ry = reaction[1] ?? 0;
          const rmz = reaction[5] ?? 0;
          sum.fx -= rx;
          sum.fy -= ry;
          sum.mz -= rmz + node.x * ry - node.y * rx;
          return sum;
        }, { fx: 0, fy: 0, mz: 0 });
        const equilibriumError = resultantError(model.nodes, appliedResultant, baseReaction);

        const floors=levelIds?model.floorConstraints.filter(floor=>levelIds.includes(floor.levelId)):model.floorConstraints;
        const masterTags = floors.map(floor => artifact.nodeTags.get(floor.masterNodeId)!);
        const displacements = session.query.nodeDisplacements(masterTags);
        const levels = floors.map(floor => {
          const values = displacements[artifact.nodeTags.get(floor.masterNodeId)!] ?? [];
          return {
            levelId: floor.levelId,
            ux: values[0] ?? Number.NaN,
            uy: values[1] ?? Number.NaN,
            rz: values[5] ?? Number.NaN,
          };
        });
        const elementForces = includeWallActions ? endForces(session, artifact) : [];
        const wallActions = includeWallActions ? wallActionsOf(session, model, artifact, elementForces) : [];
        const converged = status === 0 && equilibriumError <= 1e-5
          && levels.every(level => [level.ux, level.uy, level.rz].every(Number.isFinite))
          && wallActions.every(action => [action.axial, action.shear, action.moment].every(Number.isFinite));

 return {caseId:artifact.caseId,appliedResultant,baseReaction,equilibriumError,converged,levels,wallActions,...(elementForces.length?{elementForces}:{})};
}

/** Every element's twelve local end forces, read at once. */
export function endForces(session:OpenSeesNativeSession,artifact:OpenSees3DStaticArtifact):ElementEndForces[]{
 const ids=[...artifact.elementTags.keys()],packed=session.query.elementResponsesPacked(Int32Array.from(ids.map(id=>artifact.elementTags.get(id)!)),12,['localForce']);
 return ids.map((elementId,index)=>({elementId,forces:Array.from(packed.subarray(12*index,12*index+12))}));
}
function appliedResultantFor(model: SpatialStructuralModel, caseId: string): { fx: number; fy: number; mz: number } {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  return model.loads.filter(load => load.caseId === caseId).reduce((sum, load) => {
    const node = nodes.get(load.nodeId)!;
    sum.fx += load.fx;
    sum.fy += load.fy;
    sum.mz += load.mz + node.x * load.fy - node.y * load.fx;
    return sum;
  }, { fx: 0, fy: 0, mz: 0 });
}


/**
 * Every wall's actions of every storey, signed: an equivalent pier's from its end forces; a wall of shells', at its
 * cut, from the global nodal forces of its panels and of the columns standing there.
 */
export function wallActionsOf(session:OpenSeesNativeSession,model:SpatialStructuralModel,artifact:OpenSees3DStaticArtifact,bars:readonly ElementEndForces[]):WallStoryAction[]{
 const byId=new Map(bars.map(element=>[element.elementId,element.forces]));
 const piers=model.wallPiers.map(pier=>wallActionFrom(pier,byId.get(pier.id)!));
 return model.shells?[...piers,...wallCutActions(model,cutForces(session,model,artifact))]:piers;
}

/** The global forces at their nodes of the elements the walls' cuts take: the shells' four, the bars' two. */
function cutForces(session:OpenSeesNativeSession,model:SpatialStructuralModel,artifact:OpenSees3DStaticArtifact):ElementNodalForces[]{
 const ids=[...new Set(model.shells!.cuts.flatMap(cut=>cut.elementIds))];
 const panels=new Map(model.shells!.panels.map(panel=>[panel.id,panel.nodeIds])),bars=new Map((model.frames??[]).map(frame=>[frame.id,[frame.startNodeId,frame.endNodeId]]));
 const read=(own:readonly string[],tags:ReadonlyMap<string,number>,nodes:ReadonlyMap<string,readonly string[]>,width:number,response:string):ElementNodalForces[]=>{
  if(!own.length)return [];
  const packed=session.query.elementResponsesPacked(Int32Array.from(own.map(id=>tags.get(id)!)),width as 24,[response]);
  return own.map((elementId,index)=>({elementId,nodes:nodes.get(elementId)!.map((nodeId,k)=>({nodeId,force:Array.from(packed.subarray(width*index+6*k,width*index+6*k+6)) as unknown as NodalForce}))}));
 };
 const shells=ids.filter(id=>panels.has(id)),frames=ids.filter(id=>bars.has(id));
 if(shells.length+frames.length!==ids.length)throw new Error(`OpenSees: un corte de muro toma un elemento que no es panel ni barra: ${ids.find(id=>!panels.has(id)&&!bars.has(id))}.`);
 return [...read(shells,artifact.panelTags,panels,24,'forces'),...read(frames,artifact.elementTags,bars,12,'globalForce')];
}

/** A wall pier's actions at its base from its local end forces, signed as WallStoryAction asks. */
export function wallActionFrom(pier: SpatialWallPierElement, forces: ArrayLike<number>): WallStoryAction {
  const { shear: shearIndex, moment: momentIndex } = wallForceIndices(pier.direction);
  return {
    wallId: pier.wallId,
    levelId: pier.levelId,
    direction: pier.direction,
    axial: Math.abs(forces[0] ?? Number.NaN),
    signedAxial: forces[0] ?? Number.NaN,
    shear: Math.abs(forces[shearIndex] ?? Number.NaN),
    moment: Math.abs(forces[momentIndex] ?? Number.NaN),
    // Element forces at the base oppose the load. Local z runs along +X and local y along -Y.
    signedShear: (pier.direction === 'x' ? -1 : 1) * (forces[shearIndex] ?? Number.NaN),
    signedMoment: forces[momentIndex] ?? Number.NaN,
    station: 'bottom',
  };
}
