import { Csi3DStaticStrategy, type Csi3DStaticStrategyOptions } from './csi/Csi3DStaticStrategy.js';
import { Sap2000ModelAdapter, type CsiRequestClient } from './sap2000/Sap2000ModelAdapter.js';
import { win32 } from 'node:path';

export interface Sap2000StaticStrategyOptions extends Csi3DStaticStrategyOptions {
  /** User-selected intermediate S2K file used to import nonuniform reference grids. */
  gridFilePath?: string;
}

/** Same nodes, frame properties, loads, releases and result reader as the ETABS strategy. */
export class Sap2000StaticStrategy extends Csi3DStaticStrategy {
  constructor(client: CsiRequestClient, options: Sap2000StaticStrategyOptions = {}) {
    super(client, { ...options, ...(options.savePath ? { savePath: win32.resolve(options.savePath) } : {}) },
      new Sap2000ModelAdapter(client, options.gridFilePath ? win32.resolve(options.gridFilePath) : undefined));
  }
}
