import type { ConsistentDimension } from '@app-alba/engineering-units';
import { e030Edition } from '@app-alba/peru-rne';
import { compareWallTags } from '@app-alba/analysis-core/utils/compareWallTags';
import type { WorkbookBook, WorkbookCell } from '../../shared/contracts.js';
import { createDisplayUnits } from '../features/units/displayUnits.js';
import { upToDateJobRecords } from '../project/jobs.js';
import { levelsText } from './modelingProcedure.js';
import type { ProjectDocument } from '../project/ProjectDocument.js';

type Sheet = WorkbookBook['sheets'][number];
type Section = NonNullable<Sheet['sections']>[number];
/** A number with the formula it is worked from, in the notation of the workbook: `{c:N}` this row, `{rc:K,N}` row K of the block. */
const worked = (value: number, formula: string): WorkbookCell => ({ value, formula });
const sum = (column: number, from: number, to: number) => `SUM({rc:${from},${column}}:{rc:${to},${column}})`;
const value = (cell: WorkbookCell) => typeof cell === 'object' && cell ? cell.value : typeof cell === 'number' ? cell : 0;

/** One block for the levels that have the same rows, titled by them: "Niveles N1-N2". */
function merged(blocks: readonly { level: string; note?: string; section: Section }[], order: readonly string[]): Section[] {
  // Equal to nine figures: the same level worked twice differs in the last digits only.
  const key = (section: Section) => JSON.stringify(section.rows, (_, item: unknown) => typeof item === 'number' ? +item.toPrecision(9) : item);
  const groups: { levels: string[]; note?: string; section: Section }[] = [];
  for (const block of blocks) {
    const same = groups.find((group) => key(group.section) === key(block.section));
    if (same) same.levels.push(block.level); else groups.push({ levels: [block.level], ...(block.note ? { note: block.note } : {}), section: block.section });
  }
  return groups.map(({ levels, note, section }) => ({ ...section, title: `${levels.length > 1 ? 'Niveles' : 'Nivel'} ${levelsText(levels, order)}${note ? ` (${note})` : ''}` }));
}

/**
 * The centres of mass and of rigidity of each level, worked in Excel: the weight of every element and its moments for
 * the centre of mass, and the stiffness of every wall and its moments for the centre of rigidity, each with its formula.
 * In the units of the project.
 */
export function centersWorkbook(document: ProjectDocument): WorkbookBook {
  const jobs = upToDateJobRecords(document), model = jobs.model?.data, rigidity = model?.rigidity;
  if (!model || !rigidity) throw new Error('Calcula el modelo para tener los centros de masa y de rigidez.');
  const units = createDisplayUnits(document.settings.units), to = (value: number, dimension: ConsistentDimension) => units.toDisplay(value, dimension);
  const unit = (dimension: ConsistentDimension) => units.unit(dimension), [F, L] = [unit('force'), unit('length')];
  const sheets: Sheet[] = [], order = model.levels.map((level) => level.id);

  // The centre of mass: the seismic weight of each element where it acts, added up wall by wall, a column for each component.
  const weights = (jobs.metering ?? jobs.verification)?.data.levels;
  if (weights?.some((level) => level.seismicContributions?.length)) {
    const sections = merged(weights.filter((level) => level.seismicContributions?.length).map((level) => {
      const items = level.seismicContributions!, owners = [...new Set(items.map((item) => item.owner))].sort(compareWallTags);
      const components = [...new Set(items.map((item) => item.component))], m = components.length, [P, X, Y] = [2 + m, 3 + m, 4 + m];
      const rows: WorkbookCell[][] = owners.map((owner) => {
        const own = items.filter((item) => item.owner === owner), p = own.reduce((s, item) => s + to(item.weight, 'force'), 0);
        const x = own.reduce((s, item) => s + to(item.weight, 'force') * to(item.centroid.x, 'length'), 0) / p, y = own.reduce((s, item) => s + to(item.weight, 'force') * to(item.centroid.y, 'length'), 0) / p;
        const parts = components.map((component) => { const w = own.filter((item) => item.component === component).reduce((s, item) => s + to(item.weight, 'force'), 0); return w ? w : null; });
        return [owner, ...parts, worked(p, `SUM({c:1}:{c:${m}})`), x, y, worked(p * x, `{c:${P - 1}}*{c:${X - 1}}`), worked(p * y, `{c:${P - 1}}*{c:${Y - 1}}`)];
      });
      const n = rows.length, column = (index: number) => rows.reduce((s, row) => s + value(row[index]!), 0);
      const [p, px, py] = [column(P - 1), column(P + 2), column(P + 3)];
      rows.push(['Total', ...components.map((_, k) => worked(column(k + 1), sum(k + 1, 0, n - 1))), worked(p, sum(P - 1, 0, n - 1)), null, null, worked(px, sum(P + 2, 0, n - 1)), worked(py, sum(P + 3, 0, n - 1))]);
      rows.push(['Centro de masa', ...Array<WorkbookCell>(m + 1).fill(null), worked(px / p, `{rc:${n},${P + 2}}/{rc:${n},${P - 1}}`), worked(py / p, `{rc:${n},${P + 3}}/{rc:${n},${P - 1}}`), null, null]);
      return { level: level.id, section: { title: '', headers: ['Elemento', ...components.map((component) => `${component} (${F})`), `P (${F})`, `x (${L})`, `y (${L})`, `P·x (${F}·${L})`, `P·y (${F}·${L})`],
        rows, decimals: [null, ...components.map(() => 3), 3, 3, 3, 3, 3] } };
    }), order);
    sheets.push({ name: 'Centro de masa', headers: [], rows: [], sections });
  }

  // The centre of rigidity: each wall as a cantilever or fixed at both ends, by bending and shear.
  if (rigidity.method === 'independent-story-walls') {
    const flexibility = `${L}/${F}`;
    const sections = merged(rigidity.levels.map((level) => {
      const walls = rigidity.walls.filter((wall) => wall.levelId === level.levelId)
        .sort((a, b) => a.direction.localeCompare(b.direction) || compareWallTags(a.wallId, b.wallId));
      const rows: WorkbookCell[][] = walls.map((wall) => {
        const h = to(wall.height, 'length'), e = to(wall.e, 'stress'), g = to(wall.g, 'stress'), i = to(wall.inertia, 'inertia'), av = to(wall.shearArea, 'area');
        const x = to(wall.x, 'length'), y = to(wall.y, 'length'), c = wall.coefficient;
        const bending = h ** 3 / (c * e * i), shear = h / (g * av), k = 1 / (bending + shear), along = wall.direction === 'x';
        return [wall.wallId, wall.direction.toUpperCase(), h, e, g, i, av, c, worked(bending, '{c:2}^3/({c:7}*{c:3}*{c:5})'), worked(shear, '{c:2}/({c:4}*{c:6})'),
          worked(k, '1/({c:8}+{c:9})'), x, y, worked(k * (along ? y : x), along ? '{c:10}*{c:12}' : '{c:10}*{c:11}')];
      });
      const nx = walls.filter((wall) => wall.direction === 'x').length, n = rows.length;
      const total = (from: number, count: number, column: number) => rows.slice(from, from + count).reduce((s, row) => s + value(row[column]!), 0);
      const [kx, kxy, ky, kyx] = [total(0, nx, 10), total(0, nx, 13), total(nx, n - nx, 10), total(nx, n - nx, 13)];
      const blank = (count: number) => Array<WorkbookCell>(count).fill(null);
      rows.push(['Σ muros en X', '', ...blank(8), worked(kx, sum(10, 0, nx - 1)), null, null, worked(kxy, sum(13, 0, nx - 1))]);
      rows.push(['Σ muros en Y', '', ...blank(8), worked(ky, sum(10, nx, n - 1)), null, null, worked(kyx, sum(13, nx, n - 1))]);
      rows.push(['Centro de rigidez', '', ...blank(9), worked(kyx / ky, `{rc:${n + 1},13}/{rc:${n + 1},10}`), worked(kxy / kx, `{rc:${n},13}/{rc:${n},10}`), null]);
      return { level: level.levelId, note: rigidity.endCondition === 'cantilever' ? 'voladizo, c = 3' : 'doblemente empotrado, c = 12', section: { title: '',
        headers: ['Muro', 'Dir.', `h (${L})`, `E (${unit('stress')})`, `G (${unit('stress')})`, `I (${unit('inertia')})`, `Av (${unit('area')})`, 'c',
          `h³/(c·E·I) (${flexibility})`, `h/(G·Av) (${flexibility})`, `k (${unit('translationalStiffness')})`, `x (${L})`, `y (${L})`, `k·y, k·x (${F})`],
        rows, decimals: [null, null, 3, 0, 0, 5, 4, 0, null, null, 2, 3, 3, 2] } };
    }), order);
    sheets.push({ name: 'Centro de rigidez', headers: [], rows: [], sections });
  }

  // Both centres of each level and how far apart they are.
  const centre = (id: string) => model.levels.find((level) => level.id === id)?.centerOfMass;
  sheets.push({ name: 'Resumen', headers: ['Nivel', `xCM (${L})`, `yCM (${L})`, `xCR (${L})`, `yCR (${L})`, `ex (${L})`, `ey (${L})`],
    rows: rigidity.levels.map((level) => { const cm = centre(level.levelId), cr = level.centerOfRigidity, x = to(cr.x, 'length'), y = to(cr.y, 'length');
      if (!cm) return [level.levelId, null, null, x, y, null, null];
      const [mx, my] = [to(cm.x, 'length'), to(cm.y, 'length')];
      return [level.levelId, mx, my, x, y, worked(mx - x, '{c:1}-{c:3}'), worked(my - y, '{c:2}-{c:4}')]; }),
    decimals: [null, 3, 3, 3, 3, 3, 3] });

  // The accidental eccentricity as the analysis applied it: e = r·B, B the plan across the earthquake; one row for the levels alike.
  const torsion = jobs.analysis?.data.accidentalTorsion;
  if (torsion?.length) {
    const clause = e030Edition(document.settings.building.seismicParameters.edition).references.accidentalEccentricity, groups = new Map<string, { direction: 'x' | 'y'; levels: string[]; b: number; r: number }>();
    for (const row of [...torsion].sort((a, b) => a.direction.localeCompare(b.direction) || order.indexOf(a.levelId) - order.indexOf(b.levelId))) {
      const b = to(row.dimension, 'length'), key = `${row.direction}|${b.toPrecision(9)}|${row.ratio}`, group = groups.get(key);
      if (group) group.levels.push(row.levelId); else groups.set(key, { direction: row.direction, levels: [row.levelId], b, r: row.ratio });
    }
    sheets.push({ name: 'Excentricidad accidental', headers: [], rows: [], sections: [{ title: `Excentricidad accidental${clause ? ` (E.030 ${clause})` : ''}`,
      headers: ['Sismo', 'Niveles', `B (${L})`, 'r', `e = r·B (${L})`],
      rows: [...groups.values()].map(({ direction, levels, b, r }) => [direction.toUpperCase(), levelsText(levels, order), b, r, worked(b * r, '{c:3}*{c:2}')]),
      decimals: [null, null, 3, 2, 3] }] });
  }
  return { name: `Centros de masa y rigidez ${document.settings.id || 'proyecto'}`, formulas: true, sheets };
}
