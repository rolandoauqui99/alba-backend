import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { compareWallTags } from '@app-alba/analysis-core/utils/compareWallTags';
import type { CaptureCard, CaptureSection } from '@app-alba/report-word/reports/captures/capturesWord';
import type { EtabsModelExport, EtabsModelParts, EtabsModelRequest, ProgressUpdate } from '../../shared/contracts.js';
import { runCapture } from './captureRunner.js';
import { MODEL_CAPTURE_SCRIPT } from './modelCaptureScript.js';
import { readOpenModel, usedDefinitions, withOpenEtabs, withShownCases } from './openEtabs.js';

const MODEL_TABLES = ['Story Definitions', 'Material Properties - General', 'Material Properties - Basic Mechanical Properties', 'Diaphragm Definitions', 'Mass Source Definition', 'Load Pattern Definitions',
  'Load Pattern Definitions - Auto Seismic - User Loads', 'Load Case Definitions - Summary', 'Load Case Definitions - Linear Static', 'Modal Case Definitions - Eigen', 'Load Combination Definitions'];
const MODAL_TABLES = ['Modal Periods And Frequencies', 'Modal Participating Mass Ratios'];
const RESULT_TABLES = ['Story Drifts', 'Story Max Over Avg Drifts', 'Story Max Over Avg Displacements', 'Diaphragm Center Of Mass Displacements', 'Story Forces', 'Centers Of Mass And Rigidity', 'Base Reactions', 'Joint Reactions'];
const WALL_TABLE = 'Pier Forces';
const DIAGRAMS: Readonly<Record<string, string>> = { 'Moment 3-3': 'Momento 3-3', 'Shear 2-2': 'Cortante 2-2', 'Axial Force': 'Fuerza axial' };
const PLOTS: Readonly<Record<string, string>> = { 'Max story displ': 'Desplazamiento máximo por piso', 'Max story drifts': 'Derivas máximas por piso', 'Story shears': 'Cortante por piso' };

/** What ETABS photographed in a step: what it is of, as ETABS names it, and its image. */
export interface Shot { caption: string; png: Uint8Array }
/** A step of the capture: what the script is told, what the engineer is told, and how its images go on the pages. */
export interface CaptureStep { line: readonly string[]; label: string; section: string; landscape?: boolean; cards(shots: readonly Shot[]): CaptureCard[] }

/** Beyond this the list of a dialog says nothing more on a page, in px. */
const LIST_HEIGHT = 300, TABLE_HEIGHT = 560;
const single = (title: string, shot: Shot, tall?: number): CaptureCard => ({ title, rows: [{ images: [{ png: shot.png }], ...(tall ? { tall } : {}) }] });
const pairs = <T>(items: readonly T[]): T[][] => Array.from({ length: Math.ceil(items.length / 2) }, (_, index) => items.slice(index * 2, index * 2 + 2));
/** Two beside one another, each under its name; the last alone keeps its half of the page. */
const beside = (shots: readonly Shot[], name = (caption: string) => caption, tall?: number): CaptureCard[] =>
  pairs(shots).map((two) => ({ rows: [{ columns: 2, images: two.map((shot) => ({ label: name(shot.caption), png: shot.png })), ...(tall ? { tall } : {}) }] }));
/** The dialog with the list first, with its first two items when they fit with it, and the rest by twos. */
const listed = (title: string) => (shots: readonly Shot[]): CaptureCard[] => shots.length ? [single(title, shots[0]!, LIST_HEIGHT), ...beside(shots.slice(1))] : [];
const sectionCards = ([list, ...rest]: readonly Shot[]): CaptureCard[] => {
  const byName = new Map<string, Shot[]>();
  for (const shot of rest) byName.set(shot.caption, [...byName.get(shot.caption) ?? [], shot]);
  return [...(list ? [single('Lista de secciones', list, 400)] : []), ...[...byName].map(([name, [data, values]]): CaptureCard => ({ title: `Sección ${name}`, rows: [{
    images: [{ label: 'Datos de la sección', png: data!.png, share: 2 }, ...(values ? [{ label: 'Propiedades asignadas', png: values.png, share: 1 }] : [])] }] }))];
};
/** A table in several images says which of them each is. */
const tableCards = (shots: readonly Shot[]): CaptureCard[] => shots.map((shot, index) => {
  const same = shots.filter((other) => other.caption === shot.caption).length, at = shots.slice(0, index).filter((other) => other.caption === shot.caption).length + 1;
  return single(same > 1 ? `${shot.caption} (${at} de ${same})` : shot.caption, shot, TABLE_HEIGHT);
});

/** Every step of an export, in the order of the document. */
export function captureSteps(parts: EtabsModelParts, results: EtabsModelRequest['results'], used: { sections: readonly string[]; materials: readonly string[]; diaphragms: readonly string[] }, cases: readonly { name: string; kind: 'case' | 'combo' | 'modal' }[]): CaptureStep[] {
  const steps: CaptureStep[] = [], add = (section: string, label: string, line: readonly string[], cards: CaptureStep['cards'], landscape = false) => void steps.push({ section, label, line, cards, landscape });
  if (parts.views) {
    add('Vistas del modelo', 'Vista 3D', ['solid'], (shots) => shots.map((shot) => single('Vista 3D', shot)));
    add('Vistas del modelo', 'Pisos', ['stories'], (shots) => shots.map((shot) => single('Pisos y alturas', shot)));
    add('Vistas del modelo', 'Plantas', ['plans'], (shots) => beside(shots, (name) => `Planta ${name}`));
  }
  if (parts.materials) add('Materiales', 'Materiales', ['materials', ...used.materials], listed('Lista de materiales'));
  // The walls, as in the rest of the documents, after the other sections.
  const isWall = (name: string) => /^M\d+[XY]$/i.test(name), sections = [...used.sections].sort((a, b) => Number(isWall(a)) - Number(isWall(b)) || (isWall(a) ? compareWallTags(a, b) : a.localeCompare(b, 'es', { numeric: true })));
  if (parts.sections && sections.length) add('Secciones', 'Secciones', ['sections', ...sections], sectionCards);
  if (parts.diaphragms) add('Diafragmas', 'Diafragmas', ['diaphragms', ...used.diaphragms], listed('Diafragmas'));
  if (parts.loads) {
    const section = 'Masa y cargas';
    add(section, 'Masa', ['mass'], (shots) => shots.map((shot, index) => single(index ? `Mass Source ${shot.caption}` : 'Mass Source', shot, index ? undefined : LIST_HEIGHT)));
    add(section, 'Load Patterns', ['patterns'], (shots) => shots.map((shot, index) => single(index ? `Carga lateral ${shot.caption}` : 'Load Patterns', shot, index ? 425 : undefined)));
    add(section, 'Load Cases', ['cases'], listed('Load Cases'));
    add(section, 'Load Combinations', ['combos'], listed('Load Combinations'));
  }
  if (parts.tables) add('Tablas del modelo', 'Tablas del modelo', ['tables', 'MODEL DEFINITION', ...MODEL_TABLES], tableCards, true);
  const chosen = results ? cases.filter((item) => results.cases.includes(item.name) && item.kind !== 'modal') : [];
  if (!results) return steps;
  const section = 'Resultados', kind = (item: { kind: string }) => item.kind === 'combo' ? 'Combo' : 'Case';
  if (results.shapes) for (const item of chosen) add(section, `Deformada ${item.name}`, ['shape', kind(item), item.name], (shots) => shots.map((shot) => single(`Deformada - ${item.name}`, shot)));
  if (results.diagrams) for (const item of chosen) for (const [component, title] of Object.entries(DIAGRAMS)) add(section, `${title} ${item.name}`, ['diagram', kind(item), item.name, component], (shots) => shots.map((shot) => single(`${title} - ${item.name}`, shot)));
  if (results.plots && chosen.length) add(section, 'Gráficos por piso', ['plots', ...chosen.flatMap((item) => Object.keys(PLOTS).map((plot) => `${plot}|${item.name}`))], (shots) => shots.map((shot) => {
    const [plot = '', name = ''] = shot.caption.split('|'); return single(`${PLOTS[plot] ?? plot} - ${name}`, shot);
  }));
  const modal = results.cases.some((name) => cases.some((item) => item.name === name && item.kind === 'modal'));
  const tables = [...(results.tables && modal ? MODAL_TABLES : []), ...(results.tables && chosen.length ? RESULT_TABLES : []), ...(results.walls && chosen.length ? [WALL_TABLE] : [])];
  if (tables.length) add(section, 'Tablas de resultados', ['tables', 'ANALYSIS RESULTS', ...tables], tableCards, true);
  return steps;
}

/** A document of its own for each part of the model, with its pages: one after another the steps whose pages go the same way. */
export function captureDocuments(steps: readonly CaptureStep[], shots: readonly (readonly Shot[])[]): { name: string; sections: CaptureSection[] }[] {
  const documents = new Map<string, { title?: string; landscape: boolean; cards: CaptureCard[] }[]>();
  steps.forEach((step, index) => {
    const cards = step.cards(shots[index] ?? []), landscape = !!step.landscape;
    if (!cards.length) return;
    const sections = documents.get(step.section) ?? [], last = sections.at(-1);
    if (last?.landscape === landscape) last.cards.push(...cards);
    else sections.push({ ...(last ? {} : { title: step.section }), landscape, cards: [...cards] });
    documents.set(step.section, sections);
  });
  return [...documents].map(([name, sections]) => ({ name, sections }));
}

/** Where a part of the model is written in the folder chosen. */
export const documentPath = (directory: string, model: string, part: string, copy = 0): string =>
  join(directory, `${model.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'modelo'} - ${part}${copy ? ` (${copy + 1})` : ''}.docx`);

/** Writes it; with that file open in Word, beside it under the next name that is free, so that the captures are not lost. */
async function writeDocument(directory: string, model: string, part: string, data: Uint8Array): Promise<string> {
  for (let copy = 0; ; copy++) {
    const path = documentPath(directory, model, part, copy);
    try { await writeFile(path, data, copy ? { flag: 'wx' } : {}); return path; } catch (error) {
      if (copy >= 20 || !['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
}

export interface ModelCaptureEvents { shots: { step: number; caption: string; path: string }[]; notes: { step: number; message: string }[]; step: number; ended?: 'done' | 'stopped'; failure?: string }
/** Takes in a line of the script: what it has done so far. */
export function readModelLine(events: ModelCaptureEvents, line: string): void {
  const [kind, ...parts] = line.split('\t');
  if (kind === 'STEP') events.step = Number(parts[0]);
  else if (kind === 'SHOT') events.shots.push({ step: Number(parts[0]), caption: parts[1] ?? '', path: parts[2]! });
  else if (kind === 'NOTE') events.notes.push({ step: Number(parts[0]), message: parts[1] ?? '' });
  else if (kind === 'DONE' || kind === 'STOPPED') events.ended = kind === 'DONE' ? 'done' : 'stopped';
  else if (kind === 'FAIL') events.failure = parts[0] || 'ETABS no respondió.';
}

/**
 * Photographs what is asked of the model open in ETABS and writes each part in a Word file of the folder: which, and what could not
 * be taken. Before starting it asks whether to replace the files already there. Undefined when stopped or not to be replaced.
 */
export async function exportEtabsModel(hosts: readonly string[], directory: string, request: EtabsModelRequest, replace: (existing: number) => Promise<boolean>, progress: (update: ProgressUpdate) => void, signal: AbortSignal): Promise<EtabsModelExport | undefined> {
  const folder = await mkdtemp(join(tmpdir(), 'alba-etabs-'));
  try {
    return await withOpenEtabs(hosts, async (client) => {
      const open = await readOpenModel(client), ready = open.cases.filter((item) => item.ready);
      const steps = captureSteps(request.parts, request.results, await usedDefinitions(client), ready);
      if (!steps.length) throw new Error('No hay nada que exportar.');
      const planned = [...new Set(steps.map((step) => documentPath(directory, open.name, step.section)))];
      const existing = (await Promise.all(planned.map((path) => access(path).then(() => true, () => false)))).filter(Boolean).length;
      if (existing && !await replace(existing)) return undefined;
      const events: ModelCaptureEvents = { shots: [], notes: [], step: 0 };
      const report = () => progress({ message: steps[Math.min(events.step, steps.length - 1)]!.label, stage: 'etabs-model', done: events.step, total: steps.length });
      const capture = () => runCapture(folder, MODEL_CAPTURE_SCRIPT, { name: 'Plan', lines: steps.map((step) => step.line.join('\t')) }, (line) => { readModelLine(events, line); report(); }, signal);
      report();
      const named = (kind: string) => ready.filter((item) => request.results?.cases.includes(item.name) && (item.kind === 'combo') === (kind === 'combo')).map((item) => item.name);
      if (request.results) await withShownCases(client, named('case'), named('combo'), capture); else await capture();
      if (events.failure || !events.ended) throw new Error(events.failure ?? 'La captura terminó antes de tiempo.');
      if (events.ended === 'stopped') return undefined;
      const shots: Shot[][] = steps.map(() => []);
      for (const { step, caption, path: image } of events.shots) shots[step]!.push({ caption, png: new Uint8Array(await readFile(image)) });
      if (!events.shots.length) throw new Error(events.notes[0]?.message ?? 'ETABS no mostró nada que capturar.');
      const { capturesWord } = await import('@app-alba/report-word/reports/captures/capturesWord');
      const files: string[] = [];
      for (const { name, sections } of captureDocuments(steps, shots)) files.push(basename(await writeDocument(directory, open.name, name, await capturesWord(`${open.name} - ${name}`, sections))));
      return { files, notes: events.notes.map(({ step, message }) => `${steps[step]?.label ?? 'Vista final'}: ${message}`), images: events.shots.length };
    });
  } finally { await rm(folder, { recursive: true, force: true }).catch(() => undefined); }
}
