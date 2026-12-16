import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { eConstraintAxis, eItemType, eUnits, eMatType, type EtabsClient } from 'csi-ts';
import type { StructuralUnitSelection } from '@app-alba/structural-core/units/StructuralModelUnits';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { PreparedEtabsGrid } from '../etabs/EtabsReferenceGridWriter.js';
import type { CsiPlatformAdapter } from '../csi/CsiPlatformAdapter.js';
import type { EtabsSeismicApplication } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import { Sap2000UserSeismicLoadWriter } from './Sap2000UserSeismicLoadWriter.js';
import { CsiModelNames } from '../csi/CsiModelNames.js';
import { Sap2000ModalBackend } from './Sap2000ModalBackend.js';
import type { CsiModalBackend } from '../csi/CsiModalBackend.js';

export interface CsiRequestClient extends EtabsClient {
  requestApi<T>(api: string, method: string, parameters?: Record<string, unknown>): Promise<T>;
}

/** Only the operations whose semantics differ from ETABS. All frame mechanics stay shared. */
export class Sap2000ModelAdapter implements CsiPlatformAdapter {
  readonly modal: CsiModalBackend;
  constructor(readonly client: CsiRequestClient, readonly gridFilePath?: string) { this.modal = new Sap2000ModalBackend(client); }

  preflightSeismicLoads(): void { Sap2000UserSeismicLoadWriter.preflight(this.client); }

  async defineShell(name: string, material: string, thickness: number): Promise<void> {
    await this.client.requestApi('cPropArea', 'SetShell_1', { Name: name, ShellType: 1, IncludeDrillingDOF: true, MatProp: material, MatAng: 0, Thickness: thickness, Bending: thickness });
  }

  async keepMesh(name: string): Promise<void> { await this.client.requestApi('cAreaObj', 'SetAutoMesh', { Name: name, MeshType: 0 }); }

  defineSeismicLoads(model: SpatialStructuralModel, diaphragms: ReadonlyMap<string,string>, application?: EtabsSeismicApplication): Promise<void> {
    return new Sap2000UserSeismicLoadWriter(this.client,application).define(model,diaphragms);
  }

  async initializeModel(): Promise<void> {
    // A fresh SAP2000 instance has no model yet: reading its lock first can throw.
    try { await this.client.sapModel.initializeNewModel(eUnits.kN_m_C); }
    catch (error) {
      const detail = (error as { detail?: { api?: string; method?: string; code?: number } }).detail;
      if (detail?.api !== 'cSapModel' || detail.method !== 'InitializeNewModel' || detail.code !== 1 || !await this.client.sapModel.getModelIsLocked()) throw error;
      await this.client.sapModel.setModelIsLocked(false);
      await this.client.sapModel.initializeNewModel(eUnits.kN_m_C);
    }
  }

  async setDisplayUnits(selection: StructuralUnitSelection): Promise<void> {
    const force: Record<string, string> = { tf: 'Ton', kgf: 'kgf', kN: 'kN', N: 'N', lbf: 'lb', kip: 'kip' };
    const temperature = selection.length === 'in' || selection.length === 'ft' ? 'F' : 'C';
    const name = `${force[selection.force]}_${selection.length}_${temperature}`;
    if (!(name in eUnits)) throw new Error(`SAP2000 cannot display ${selection.force}-${selection.length}; choose a supported CSI unit pair.`);
    await this.client.sapModel.setPresentUnits(eUnits[name as keyof typeof eUnits]);
  }

  async ensureRebar(): Promise<void> {
    if ((await this.client.propMaterial.getNameList(eMatType.Rebar)).myName.length) return;
    // Section design metadata only; frame stiffness continues to use the configured concrete.
    await this.client.propMaterial.setMaterial(CsiModelNames.rebar, eMatType.Rebar);
    await this.client.propMaterial.setMPIsotropic(CsiModelNames.rebar, 200_000_000, 0.3, 0.000012);
  }

  async writeGrid(grid: PreparedEtabsGrid, model: SpatialStructuralModel): Promise<void> {
    if (!this.gridFilePath?.trim()) throw new Error('Configure sap2000.gridFilePath for the SAP2000 grid import.');
    const quote = (value: string) => {
      if (/["\r\n]/.test(value)) throw new Error('SAP2000 grid names cannot contain quotes or newlines.');
      return `"${value}"`;
    };
    const z = [...new Set([model.baseElevation, ...model.floorConstraints.map(floor => model.nodes.find(n => n.id === floor.masterNodeId)!.z)])].sort((a, b) => a - b);
    const version = (await this.client.sapModel.getVersion()).version;
    if (!/^\d+(\.\d+){1,3}$/.test(version)) throw new Error('Invalid SAP2000 version for S2K import.');
    const rows = ['TABLE:  "PROGRAM CONTROL"', `   ProgramName=SAP2000   Version=${version}   CurrUnits="KN, m, C"`, '',
      'TABLE:  "COORDINATE SYSTEMS"', `   Name=${quote(grid.name)}   Type=Cartesian   X=0   Y=0   Z=0   AboutZ=0   AboutY=0   AboutX=0`, '',
      'TABLE:  "GRID LINES"'];
    for (const [axis, values, labels] of [['X', grid.x, grid.xLabels], ['Y', grid.y, grid.yLabels], ['Z', z, z.map((_, i) => String(i))]] as const) {
      values.forEach((value, i) => rows.push(`   CoordSys=${quote(grid.name)}   AxisDir=${axis}   GridID=${quote(labels[i]!)}   XRYZCoord=${value}   LineType=Primary   LineColor=Gray8Dark   Visible=Yes   BubbleLoc=Both   AllVisible=Yes   BubbleSize=1.25`));
    }
    rows.push('', 'END TABLE DATA');
    await mkdir(dirname(this.gridFilePath), { recursive: true });
    await writeFile(this.gridFilePath, rows.join('\r\n'), 'utf8');
    await this.client.file.openFile(this.gridFilePath);
    const actual = await this.client.requestApi<{ coordinateX: number[]; coordinateY: number[]; coordinateZ: number[] }>('cCoordSys', 'GetCoordSys_2', { name: grid.name });
    for (const [values, expected] of [[actual.coordinateX, grid.x], [actual.coordinateY, grid.y], [actual.coordinateZ, z]]) {
      if (!values || values.length !== expected!.length || values.some((value, i) => Math.abs(value - expected![i]!) > grid.tolerance)) throw new Error('SAP2000 did not retain the requested grid coordinates.');
    }
  }

  async assignDiaphragms(model: SpatialStructuralModel, points: ReadonlyMap<string, string>): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const floor of model.floorConstraints) {
      const name = CsiModelNames.diaphragm(floor.levelId);
      if ([...names.values()].includes(name)) throw new Error('Duplicate SAP2000 diaphragm constraint name.');
      await this.client.constraint.setDiaphragm(name, eConstraintAxis.Z, 'Global');
      const definition = await this.client.constraint.getDiaphragm(name);
      if (definition.axis !== eConstraintAxis.Z || definition.cSys.toLowerCase() !== 'global') throw new Error(`SAP2000 diaphragm ${name} is not horizontal.`);
      for (const id of [floor.masterNodeId, ...floor.constrainedNodeIds]) {
        await this.client.requestApi('cPointObj', 'SetConstraint', { Name: points.get(id)!, ConstraintName: name, ItemType: eItemType.Objects, Replace: false });
        const actual = await this.client.requestApi<{ constraintName: string[] }>('cPointObj', 'GetConstraint', { Name: points.get(id)! });
        if (!actual.constraintName?.includes(name)) throw new Error(`SAP2000 did not assign ${name} to ${id}.`);
      }
      names.set(floor.levelId, name);
    }
    return names;
  }
}
