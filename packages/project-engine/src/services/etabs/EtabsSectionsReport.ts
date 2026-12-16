import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EtabsWallSection, ProgressUpdate, ReportCard } from '../../shared/contracts.js';
import { runCapture } from './captureRunner.js';
import { SECTION_DIALOGS_SCRIPT } from './sectionDialogsScript.js';

/** A property as ETABS shows it: "Area, m2" and "1.3648". */
export interface ShownProperty { label: string; value: string }
interface Capture { wall: string; images: readonly [string, string]; shown: readonly ShownProperty[] }
export interface CaptureEvents { captures: Capture[]; missing: string[]; ended?: 'done' | 'stopped'; failure?: string }

/** Takes in a line of the script: what it has done so far. */
export function readCaptureLine(events: CaptureEvents, rows: ShownProperty[], line: string): void {
  const [kind, ...parts] = line.split('\t');
  if (kind === 'ROW') rows.push({ label: parts[1] ?? '', value: parts[2] ?? '' });
  else if (kind === 'WALL') events.captures.push({ wall: parts[0]!, images: [parts[1]!, parts[2]!], shown: rows.splice(0) });
  else if (kind === 'MISSING' || kind === 'OTHER') events.missing.push(parts[0]!);
  else if (kind === 'DONE' || kind === 'STOPPED') events.ended = kind === 'DONE' ? 'done' : 'stopped';
  else if (kind === 'FAIL') events.failure = parts[0] || 'ETABS no respondió.';
}

/** The lengths ETABS may show its properties in, in metres, the unit the model keeps its own. */
const METRES: Readonly<Record<string, number>> = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 };
const COMPARED = [['Area', 'area'], ['AS2', 'as2'], ['AS3', 'as3'], ['I33', 'i33'], ['I22', 'i22'], ['J', 'torsion']] as const;

/** The properties ETABS shows with another value than the model of the project gives them, by name. */
export function sectionDifferences(own: EtabsWallSection['properties'], shown: readonly ShownProperty[]): string[] {
  return COMPARED.flatMap(([name, id]) => {
    const row = shown.find(({ label }) => label.split(',')[0]!.trim().toLowerCase() === name.toLowerCase());
    const unit = /^([a-z]+)(\d?)$/.exec(row?.label.split(',')[1]?.trim().toLowerCase() ?? ''), metres = unit ? METRES[unit[1]!] : undefined;
    const read = row ? Number(row.value.replace(',', '.')) : NaN;
    if (!unit || !metres || !Number.isFinite(read)) return [];
    const power = Number(unit[2] || 1), expected = own[id] / metres ** power;
    // ETABS writes about four figures, and as zero what is nothing beside the area of the section.
    const negligible = 1e-5 * (own.area / metres ** 2);
    const same = Math.abs(read - expected) <= 2e-3 * Math.abs(expected) || (power === 2 && Math.abs(read) <= negligible && Math.abs(expected) <= negligible);
    return same ? [] : [name];
  });
}

const size = (png: Uint8Array) => { const header = new DataView(png.buffer, png.byteOffset, png.byteLength); return { width: header.getUint32(16), height: header.getUint32(20) }; };
/** The width the two dialogs share on the page, in px, the second as narrow as two walls on a page need it. */
const PAGE = 664, SECOND = 226;

/** The two dialogs of a wall on its card, side by side. */
export async function captureCard({ title, note }: Pick<EtabsWallSection, 'title' | 'note'>, images: readonly [string, string]): Promise<ReportCard> {
  const widths = [PAGE - SECOND - 16, SECOND] as const, labels = ['Datos de la sección', 'Propiedades asignadas'] as const;
  const views = await Promise.all(images.map(async (path, index) => {
    const png = new Uint8Array(await readFile(path)), { width, height } = size(png);
    return { label: labels[index]!, png, width: widths[index]!, height: height * widths[index]! / width };
  }));
  return { title, note, beside: true, fitted: true, views, groups: [] };
}

export interface EtabsSections { cards: ReportCard[]; missing: string[]; different: string[]; stopped: boolean }

/** Photographs in the ETABS that is open the section of each wall and what it is assigned, and compares it with the project. */
export async function captureEtabsSections(walls: readonly EtabsWallSection[], progress: (update: ProgressUpdate) => void, signal: AbortSignal): Promise<EtabsSections> {
  const folder = await mkdtemp(join(tmpdir(), 'alba-etabs-'));
  try {
    const events: CaptureEvents = { captures: [], missing: [] }, rows: ShownProperty[] = [];
    let told = -1;
    const report = () => { const done = events.captures.length + events.missing.length; if (done !== told) progress({ message: 'Capturando las secciones en ETABS', stage: 'etabs-sections', done: told = done, total: walls.length }); };
    report();
    await runCapture(folder, SECTION_DIALOGS_SCRIPT, { name: 'Walls', lines: walls.map((wall) => wall.tag) }, (line) => { readCaptureLine(events, rows, line); report(); }, signal);
    if (events.failure || !events.ended) {
      const next = walls[events.captures.length + events.missing.length];
      throw new Error(`${events.failure ?? 'La captura terminó antes de tiempo.'}${next && events.captures.length ? ` Se detuvo en ${next.tag}.` : ''}`);
    }
    const byTag = new Map(walls.map((wall) => [wall.tag, wall]));
    return {
      cards: await Promise.all(events.captures.map(({ wall, images }) => captureCard(byTag.get(wall)!, images))),
      missing: events.missing,
      different: events.captures.flatMap(({ wall, shown }) => { const names = sectionDifferences(byTag.get(wall)!.properties, shown); return names.length ? [`${wall} (${names.join(', ')})`] : []; }),
      stopped: events.ended === 'stopped',
    };
  } finally { await rm(folder, { recursive: true, force: true }).catch(() => undefined); }
}
