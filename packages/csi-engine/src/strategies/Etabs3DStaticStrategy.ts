import { Csi3DStaticStrategy } from './csi/Csi3DStaticStrategy.js';
export type { Csi3DStaticStrategyOptions as Etabs3DStaticStrategyOptions } from './csi/Csi3DStaticStrategy.js';
/** ETABS entry point; mechanics are shared through the CSI strategy, not SAP inheritance. */
export class Etabs3DStaticStrategy extends Csi3DStaticStrategy {}
