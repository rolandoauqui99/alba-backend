import type { ConnectToSap2000Options } from 'csi-ts';

/** 07-etabs.ts contains the SHARED model settings: sections, offsets, colors, names and groups.
 * SAP2000 consumes the same placed model and settings; this file only configures its connection.
 * Select the engine in 02-execution.ts; exact output destinations live in 01-files.ts.
 * Seismic patterns use native User Loads: global XY from APP-ALBA and explicit Mz.
 * Additional automatic eccentricity is zero; nodal forces are not assigned a second time.
 */
export const sap2000Connection: ConnectToSap2000Options = {
  attachOnly: false,
  requestTimeoutMs: 120000,
  startupTimeoutMs: 180000,
  // sap2000ExecutablePath: 'C:/Program Files/Computers and Structures/SAP2000 21/SAP2000.exe',
};
