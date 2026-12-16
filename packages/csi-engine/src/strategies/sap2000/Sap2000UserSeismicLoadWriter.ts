import { eLoadPatternType, requireEtabsCapabilities } from 'csi-ts';
import type { SpatialStructuralModel } from '@app-alba/structural-core/domain/types';
import type { EtabsSeismicApplication } from '@app-alba/structural-core/seismic/SeismicTorsionService';
import { defineSeismicCombinations, SEISMIC_COMBO_METHODS } from '../etabs/EtabsUserSeismicLoadWriter.js';
import type { CsiRequestClient } from './Sap2000ModelAdapter.js';

interface UserLoads {
  myType: number; eccen: number; num: number; diaph: string[];
  fX: number[]; fY: number[]; mZ: number[]; x: number[]; y: number[];
}

/** Native SAP2000 User Loads, at specified global XY, with all torsion already calculated externally. */
export class Sap2000UserSeismicLoadWriter {
  constructor(private readonly client: CsiRequestClient, private readonly application?: EtabsSeismicApplication) {}

  static preflight(client: CsiRequestClient): void {
    requireEtabsCapabilities(client, [
      { api: 'cLoadPatterns', method: 'Add' }, { api: 'cLoadPatterns', method: 'GetAutoSeismicCode' },
      ...['SetUserLoad', 'SetUserLoadValue', 'GetUserLoad'].map(method => ({ api: 'cAutoSeismic', method })),
      { api: 'cCaseStaticLinear', method: 'SetCase' }, { api: 'cCaseStaticLinear', method: 'SetLoads' }, ...SEISMIC_COMBO_METHODS,
    ]);
  }

  async define(model: SpatialStructuralModel, diaphragms: ReadonlyMap<string, string>): Promise<void> {
    const elementary = this.application ? this.application.cases.map(item => item.id) : model.loadCaseIds;
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    for (const id of elementary) {
      const loads = model.loads.filter(load => load.caseId === id);
      if (new Set(loads.map(load => load.levelId)).size !== loads.length) throw new Error(`SAP2000 User Loads require one force vector per diaphragm: ${id}.`);
      await this.client.loadPatterns.add(id, eLoadPatternType.Quake, 0, false);
      // SAP2000 type 1 preserves specified XY; type 2 uses the program's diaphragm CM.
      // Eccen=0 avoids adding accidental torsion twice.
      await this.client.requestApi('cAutoSeismic', 'SetUserLoad', { Name: id, MyType: 1, Eccen: 0 });
      for (const load of loads) {
        const diaphragm = diaphragms.get(load.levelId), node = nodes.get(load.nodeId);
        if (!diaphragm || !node) throw new Error(`Missing diaphragm/application point for ${id}/${load.levelId}.`);
        await this.client.requestApi('cAutoSeismic', 'SetUserLoadValue', {
          Name: id, Diaph: diaphragm, FX: load.fx, FY: load.fy, MZ: load.mz, X: node.x, Y: node.y,
        });
      }
      const code = await this.client.loadPatterns.getAutoSeismicCode(id);
      if (!['userload', 'userloads'].includes(code.codeName.toLowerCase().replace(/[^a-z]/g, ''))) throw new Error(`SAP2000 did not assign User Loads to ${id}.`);
      const actual = await this.client.requestApi<UserLoads>('cAutoSeismic', 'GetUserLoad', { Name: id });
      const close = (a: number | undefined, b: number) => Number.isFinite(a) && Math.abs(a! - b) <= 1e-8 * Math.max(1, Math.abs(b));
      if (actual.myType !== 1 || !close(actual.eccen, 0) || actual.num !== loads.length || new Set(actual.diaph).size !== loads.length) throw new Error(`SAP2000 User Loads configuration mismatch for ${id}.`);
      for (const load of loads) {
        const i = actual.diaph.indexOf(diaphragms.get(load.levelId)!);
        const node = nodes.get(load.nodeId)!;
        if (i < 0 || !close(actual.fX[i], load.fx) || !close(actual.fY[i], load.fy) || !close(actual.mZ[i], load.mz)
          || !close(actual.x[i], node.x) || !close(actual.y[i], node.y)) throw new Error(`SAP2000 did not retain the User Loads vector/coordinates for ${id}/${load.levelId}.`);
      }
      await this.client.loadCases.staticLinear.setCase(id);
      await this.client.loadCases.staticLinear.setLoads(id, 1, ['Load'], [id], [1]);
    }
    await defineSeismicCombinations(this.client, this.application);
  }
}
