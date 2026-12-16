import { CQC, SHARED_MODAL_METHODS, type CsiModalBackend, type CsiSpectrumFunction } from '../csi/CsiModalBackend.js';
import type { CsiRequestClient } from './Sap2000ModelAdapter.js';

/** The mass source the analysis uses: the joint masses only. */
const MASS_SOURCE = 'MASAS_E030';

/** SAP2000: its API has everything the cases need, through its own objects. */
export class Sap2000ModalBackend implements CsiModalBackend {
  public readonly requirements = [...SHARED_MODAL_METHODS, { api: 'cMassSource', method: 'SetMassSource' }, { api: 'cPropFrame', method: 'GetNameList' }, { api: 'cPropFrame', method: 'GetModifiers' }, { api: 'cPropFrame', method: 'SetModifiers' }, { api: 'cFunctionRS', method: 'SetUser' },
    { api: 'cCaseResponseSpectrum', method: 'SetModalComb' }, { api: 'cCaseResponseSpectrum', method: 'SetDampConstant' }];

  public constructor(private readonly client: CsiRequestClient) {}

  /**
   * SAP2000 keeps the joint masses only together with the elements' own (it drops them otherwise): the frames' own mass
   * is taken away instead, their sections' mass modifier zero; their weight stays.
   */
  public async defineMassSource(): Promise<void> {
    await this.client.requestApi('cMassSource', 'SetMassSource', { Name: MASS_SOURCE, MassFromElements: true, MassFromMasses: true, MassFromLoads: false, IsDefault: true, NumberLoads: 0, LoadPat: [], SF: [] });
    for (const name of (await this.client.propFrame.getNameList()).myName) {
      const value = [...(await this.client.propFrame.getModifiers(name)).value];
      value[6] = 0;
      await this.client.propFrame.setModifiers(name, value);
    }
  }

  public async defineSpectrumFunctions(functions: readonly CsiSpectrumFunction[]): Promise<void> {
    for (const item of functions) await this.client.requestApi('cFunctionRS', 'SetUser', { Name: item.name, NumberItems: item.periods.length, Period: [...item.periods], Value: [...item.values], DampRatio: item.damping });
  }

  public async combineModes(caseId: string, damping: number): Promise<void> {
    await this.client.requestApi('cCaseResponseSpectrum', 'SetModalComb', { Name: caseId, MyType: CQC, F1: 1, F2: 0, Td: 60 });
    await this.client.requestApi('cCaseResponseSpectrum', 'SetDampConstant', { Name: caseId, Damp: damping });
  }
}
