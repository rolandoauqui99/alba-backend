import { Etabs3DStaticStrategy } from '@app-alba/csi-engine';
import { SimplifiedMasonryStrategy } from '@app-alba/structural-core';
import { AnalysisEngineFactory, sap2000Strategy } from '@app-alba/structural-analysis/project';
import type { ConnectedEtabsClient, ConnectedSap2000Client } from 'csi-ts';
import type { CsiHostService } from './CsiHostService.js';
import type { OpenSeesAnalysisRunner } from './OpenSeesAnalysisRunner.js';

/** The bridge hosts of ETABS and SAP2000, where the programs are installed beside the backend. */
export interface CsiHosts {
  etabs: CsiHostService<ConnectedEtabsClient>;
  sap2000: CsiHostService<ConnectedSap2000Client>;
}

/**
 * The analysis backends: OpenSees in an isolated process always; ETABS and SAP2000 through their persistent bridge
 * hosts where they are given; the simplified method of the E.070 here, as it needs no program. All receive the same
 * model, properties and loads; only how each is reached differs.
 */
export function createAnalysisEngines(openSees: OpenSeesAnalysisRunner, csi?: CsiHosts): AnalysisEngineFactory {
  const factory = new AnalysisEngineFactory()
    .register('opensees', async () => ({
      strategy: { engine: 'opensees', analyze: (model) => openSees.analyze(model) },
      close: () => {},
    }))
    .register('simplified', async () => ({ strategy: new SimplifiedMasonryStrategy(), close: () => {} }));
  if (!csi) return factory;
  // The host connections outlive one analysis; their owner closes them on quit.
  return factory
    .register('etabs', async (context) => ({
      strategy: new Etabs3DStaticStrategy(await csi.etabs.connect(), context.csiOptions),
      close: () => {},
    }))
    .register('sap2000', async (context) => ({
      strategy: (await sap2000Strategy(await csi.sap2000.connect(), context)).strategy,
      close: () => {},
    }));
}
