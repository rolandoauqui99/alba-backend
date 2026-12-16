import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import type { ConnectedEtabsClient } from 'csi-ts';
import type { EtabsOpenModel } from '../../shared/contracts.js';

/** An analysis may take long; anything else answers at once. */
const ANALYSIS_TIME = 60 * 60_000;

/** The process of the only ETABS that is open. */
async function openProcess(): Promise<number> {
  const { stdout } = await promisify(execFile)('tasklist', ['/FI', 'IMAGENAME eq ETABS.exe', '/FO', 'CSV', '/NH'], { windowsHide: true });
  const open = [...stdout.matchAll(/^"ETABS\.exe","(\d+)"/gim)].map((match) => Number(match[1]));
  if (!open.length) throw new Error('Abre en ETABS el modelo que vas a exportar.');
  if (open.length > 1) throw new Error(`Hay ${open.length} ETABS abiertos. Deja solo el del modelo que vas a exportar.`);
  return open[0]!;
}

/** Works with the ETABS the engineer has open, never one of its own, and lets it go. */
export async function withOpenEtabs<T>(hosts: readonly string[], work: (client: ConnectedEtabsClient) => Promise<T>): Promise<T> {
  const host = hosts.find((candidate) => existsSync(candidate)), processId = await openProcess();
  if (!host) throw new Error('No se encontró EtabsRealtimeBridge.Host.exe.');
  const { connectToEtabs } = await import('csi-ts');
  const client = await connectToEtabs({ mode: 'attach', attachOnly: true, processId, hostExecutablePath: host, authToken: randomBytes(32).toString('hex'), startupTimeoutMs: 60_000, requestTimeoutMs: ANALYSIS_TIME });
  try { return await work(client); } finally { client.close(); }
}

/** As ETABS tells them: the status of a case that has results, and the kinds of a case and of what a combination adds. */
const FINISHED = 4, MODAL = 'Modal', COMBO = 'LoadCombo';
/** ETABS answers with an error when there is none. */
const orNone = async <T>(ask: Promise<T>, none: T): Promise<T> => { try { return await ask; } catch { return none; } };
const names = (list: readonly (string | null)[], count: number) => list.slice(0, count).filter((name): name is string => !!name);

/** What the open model has that can be exported: its cases and combinations, those with results said. */
export async function readOpenModel(client: ConnectedEtabsClient): Promise<EtabsOpenModel> {
  const path = await client.sapModel.getModelFilename(true);
  const status = await client.analyze.getCaseStatus();
  // ETABS names with ~ the cases it makes for itself.
  const finished = new Map(status.caseName.slice(0, status.numberItems).map((name, index) => [name, status.status[index] === FINISHED] as const).filter(([name]) => name && !name.startsWith('~')));
  const modal = new Set<string>();
  for (const name of finished.keys()) if (String((await client.loadCases.getTypeOAPI(name)).caseType) === MODAL) modal.add(name);
  const combos = await orNone(client.sapModel.respCombo.getNameList(), { numberNames: 0, myName: [] });
  const comboNames = names(combos.myName, combos.numberNames), contents = new Map<string, { name: string; combo: boolean }[]>();
  for (const name of comboNames) {
    const own = await orNone(client.sapModel.respCombo.getCaseList(name), { numberItems: 0, cNameType: [], cName: [], sF: [] });
    contents.set(name, own.cName.slice(0, own.numberItems).map((item, index) => ({ name: item, combo: String(own.cNameType[index]) === COMBO })));
  }
  return { name: basename(path || 'modelo').replace(/\.edb$/i, ''), cases: resultCases([...finished].map(([name, ready]) => ({ name, ready, modal: modal.has(name) })), contents) };
}

/** The cases and, after them, the combinations, which have results only when all they add has. */
export function resultCases(cases: readonly { name: string; ready: boolean; modal: boolean }[], combos: ReadonlyMap<string, readonly { name: string; combo: boolean }[]>): EtabsOpenModel['cases'] {
  const ready = new Map(cases.map((item) => [item.name, item.ready]));
  const hasResults = (name: string, within: readonly string[] = []): boolean => {
    const own = combos.get(name);
    return !!own?.length && !within.includes(name) && own.every((item) => item.combo ? hasResults(item.name, [...within, name]) : ready.get(item.name) === true);
  };
  return [...cases.map(({ name, ready: done, modal }) => ({ name, kind: modal ? 'modal' as const : 'case' as const, ready: done })), ...[...combos.keys()].map((name) => ({ name, kind: 'combo' as const, ready: hasResults(name) }))];
}

/** What of the definitions the model uses, out of all that ETABS brings with a new one. Empty, it cannot be told. */
export async function usedDefinitions(client: ConnectedEtabsClient): Promise<{ sections: string[]; materials: string[]; diaphragms: string[] }> {
  const frames = await orNone(client.frameObj.getAllFrames(), undefined), sections = frames ? [...new Set(names(frames.propName, frames.numberNames))].filter((name) => name !== 'None') : [];
  // Walls and slabs have materials of their own.
  const onlyFrames = await client.areaObj.count() === 0, materials = new Set<string>();
  if (onlyFrames) for (const section of sections) { const own = await orNone(client.propFrame.getMaterial(section), undefined); if (own?.matProp) materials.add(own.matProp); }
  const assigned = await orNone(client.databaseTables.getTableForDisplayArray('Joint Assignments - Diaphragms', ''), undefined);
  const column = assigned?.fieldsKeysIncluded.findIndex((key) => /^diaphragm$/i.test(key)) ?? -1;
  const diaphragms = assigned && column >= 0 ? [...new Set(assigned.tableData.filter((_, index) => index % assigned.fieldsKeysIncluded.length === column))].filter((name) => name && !/^(none|from )/i.test(name)) : [];
  return { sections, materials: [...materials], diaphragms: onlyFrames ? diaphragms : [] };
}

/** Works with the tables of ETABS showing some cases and combinations, and then those they showed. */
export async function withShownCases<T>(client: ConnectedEtabsClient, cases: readonly string[], combos: readonly string[], work: () => Promise<T>): Promise<T> {
  const tables = client.databaseTables;
  const before = await orNone(tables.getLoadCasesSelectedForDisplay(), { numberSelectedLoadCases: 0, loadCaseList: [] });
  const combosBefore = await orNone(tables.getLoadCombinationsSelectedForDisplay(), { numberSelectedLoadCombinations: 0, loadCombinationList: [] });
  await tables.setLoadCasesSelectedForDisplay([...cases]); await tables.setLoadCombinationsSelectedForDisplay([...combos]);
  try { return await work(); } finally {
    await orNone(tables.setLoadCasesSelectedForDisplay(names(before.loadCaseList, before.numberSelectedLoadCases)), undefined);
    await orNone(tables.setLoadCombinationsSelectedForDisplay(names(combosBefore.loadCombinationList, combosBefore.numberSelectedLoadCombinations)), undefined);
  }
}
