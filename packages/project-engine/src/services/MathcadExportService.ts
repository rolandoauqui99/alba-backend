import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReportDocument } from '@app-alba/calculation-report';
import type { IngecalcStatus, MathcadRoutes } from '../shared/contracts.js';
import { writeCalculationIct } from './CalculationReportService.js';

/** Where CivilMath is built while its Mathcad export is not yet in its main branch. */
export const DEFAULT_INGECALC = process.env.ALBA_INGECALC ?? 'ingecalc.exe';
/** How long a report may take to become a Mathcad sheet. */
const TIMEOUT_MS = 180_000;

/**
 * Where ingecalc is looked for, in order: the path the engineer set, the INGECALC variable, the copy an installer may
 * carry in its resources one day, and the build of CivilMath on this computer.
 */
export function ingecalcCandidates(own: { configured?: string | undefined; environment?: string | undefined; resourcesPath?: string | undefined }): string[] {
  const bundled = own.resourcesPath ? join(own.resourcesPath, 'ingecalc', 'ingecalc.exe') : undefined;
  return [own.configured, own.environment, bundled, DEFAULT_INGECALC].filter((path): path is string => !!path?.trim());
}

/** The first candidate that exists; with none, why. */
export async function locateIngecalc(candidates: readonly string[], configured?: string): Promise<IngecalcStatus> {
  for (const path of candidates) {
    try { await access(path, constants.F_OK); return { path, ...(configured ? { configured } : {}) }; } catch { /* the next one */ }
  }
  return { ...(configured ? { configured } : {}), reason: configured ? `No se encuentra ingecalc en ${configured}` : 'No se encuentra ingecalc - indicar su ruta en Configuración > Programas' };
}

/** The path the engineer set for ingecalc, kept on this computer. */
export class IngecalcSettings {
  constructor(private readonly file: string) {}
  async configured(): Promise<string | undefined> {
    try { const own = JSON.parse(await readFile(this.file, 'utf8')) as { path?: unknown }; return typeof own.path === 'string' && own.path ? own.path : undefined; } catch { return undefined; }
  }
  async set(path: string | undefined): Promise<void> { await writeFile(this.file, JSON.stringify(path ? { path } : {}), 'utf8'); }
}

/** The regions of a Mathcad sheet by how they went: computed by Mathcad, frozen, as a picture or as text. */
export function mathcadRoutes(json: string): MathcadRoutes {
  const parsed = JSON.parse(json) as { regiones?: readonly { via?: string }[] };
  const routes: MathcadRoutes = { nativa: 0, congelada: 0, imagen: 0, texto: 0, otras: 0 };
  for (const region of parsed.regiones ?? []) {
    const via = region.via as keyof MathcadRoutes | undefined;
    if (via && via !== 'otras' && via in routes) routes[via] += 1; else routes.otras += 1;
  }
  return routes;
}

/** ingecalc with its arguments, no shell between: its exit code, what it wrote, and why it failed when it did not finish. */
function run(ingecalc: string, args: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(ingecalc, [...args], { timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') {
        reject(new Error(error.killed ? `ingecalc no terminó en ${TIMEOUT_MS / 1000} s` : error.message));
        return;
      }
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
    });
  });
}

/** The first lines ingecalc wrote to say what went wrong, short. */
const brief = (stderr: string) => stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 3).join(' - ').slice(0, 400);

/**
 * The report as a Mathcad Prime sheet: written as a CivilMath sheet with its figures in a temporary folder, made a
 * .mcdx by ingecalc there and placed where the engineer chose; the temporary folder goes. Code 1 of ingecalc, a region
 * with an error in CivilMath, still gives the sheet and is told.
 */
export async function writeCalculationMcdx(ingecalc: string, mcdxPath: string, document: ReportDocument, mathcadMath: boolean): Promise<{ routes: MathcadRoutes; sheetErrors: boolean }> {
  const folder = await mkdtemp(join(tmpdir(), 'alba-mcdx-'));
  try {
    const sheet = join(folder, 'memoria.ict'), output = join(folder, 'memoria.mcdx');
    await writeCalculationIct(sheet, document);
    const result = await run(ingecalc, ['mcdx', sheet, '-o', output, '--json', ...(mathcadMath ? ['--matematica-mathcad'] : [])]);
    if (result.code !== 0 && result.code !== 1) throw new Error(`ingecalc (código ${result.code}): ${brief(result.stderr) || 'sin mensaje'}`);
    const routes = mathcadRoutes(result.stdout);
    await copyFile(output, mcdxPath);
    return { routes, sheetErrors: result.code === 1 };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
