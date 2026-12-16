import { compareWallTags } from '@app-alba/analysis-core/utils/compareWallTags';
import { DEFAULT_TRANSVERSE_LENGTH_EXPRESSION } from '@app-alba/analysis-core/analysis/TransverseLength';
import { modelPlanSvg, sectionSvg, type ReportPlan } from '@app-alba/calculation-report';
import { NumberFormatter } from '@app-alba/engineering-units';
import type { AnalyticalFrame, ProcedureBlock, StructuralModelResult } from '../../shared/contracts.js';
import { ANALYTICAL_NODE_COLORS, analyticalColor } from '../project/editor/AnalyticalSceneAdapter.js';
import { createDisplayUnits } from '../features/units/displayUnits.js';
import { upToDateJobRecords } from '../project/jobs.js';
import { planObjects } from '../project/geometry.js';
import { modelMaterials } from '../project/materials.js';
import type { ProjectDocument } from '../project/ProjectDocument.js';
import { analyticalReportModel, levelOrder, planOf } from './calculationReport/chapters.js';
import { createFormatter } from './format.js';
import { sectionColors } from './sectionResults.js';

type Point = { x: number; y: number };
type Direction = 'x' | 'y';
/** The colours of the model in the program: each wall by its direction, the arms, the lintels and the supports. */
const COLORS = { wall: '#d4d4d4', wallLine: '#8c8c8c', other: '#efefef', arm: analyticalColor('arm'), lintel: analyticalColor('lintel'), support: ANALYTICAL_NODE_COLORS.support, text: '#000000' };
/** The figures are written in the font of the Word file, which Windows has: the report's own is only in its PDF. */
const FONT = 'Calibri';
/** The room an axis has on the page, in px: two to a page. */
const FIGURE = { width: 640, height: 440 }, TEXT_PX = 10;
const round = (value: number) => +value.toFixed(4);
const close = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** The levels a bar is repeated on, as a range when they follow one another: "N1-N3", "N1, N3". */
export function levelsText(levels: readonly string[], order: readonly string[]): string {
  const at = [...new Set(levels.map((level) => order.indexOf(level)))].sort((a, b) => a - b), runs: number[][] = [];
  for (const index of at) { const run = runs.at(-1); if (run && index === run.at(-1)! + 1) run.push(index); else runs.push([index]); }
  return runs.map((run) => run.length > 1 ? `${order[run[0]!]}-${order[run.at(-1)!]}` : order[run[0]!]).join(', ');
}

/** The area, centroid and sums of a polygon from its vertices, as the model works them out. */
export function polygonCentroid(points: readonly Point[]) {
  const rows = points.map((point, index) => {
    const next = points[(index + 1) % points.length]!, cross = point.x * next.y - next.x * point.y;
    return { point, cross, sx: (point.x + next.x) * cross, sy: (point.y + next.y) * cross };
  });
  const sum = (key: 'cross' | 'sx' | 'sy') => rows.reduce((total, row) => total + row[key], 0), area = sum('cross') / 2;
  return { rows, cross: sum('cross'), sx: sum('sx'), sy: sum('sy'), area, x: sum('sx') / (6 * area), y: sum('sy') / (6 * area) };
}

/** The direction a bar runs in plan, and the line it is on. */
const runOf = (frame: AnalyticalFrame): { direction: Direction; at: number } =>
  Math.abs(frame.end.x - frame.start.x) >= Math.abs(frame.end.y - frame.start.y) ? { direction: 'x', at: frame.start.y } : { direction: 'y', at: frame.start.x };

/** An axis with lintels: the lintels on it, the arms that join them to their walls, and those walls. */
export interface ModelAxis { direction: Direction; at: number; lintels: AnalyticalFrame[]; arms: AnalyticalFrame[]; walls: string[] }
export function modelAxes(frames: readonly AnalyticalFrame[]): ModelAxis[] {
  const arms = frames.filter((frame) => frame.kind === 'arm'), axes: ModelAxis[] = [];
  for (const lintel of frames.filter((frame) => frame.kind === 'lintel' || frame.kind === 'sill')) {
    const { direction, at } = runOf(lintel);
    let axis = axes.find((item) => item.direction === direction && close(item.at, at));
    if (!axis) axes.push(axis = { direction, at, lintels: [], arms: [], walls: [] });
    axis.lintels.push(lintel);
    for (const arm of arms.filter((item) => item.endNodeId === lintel.startNodeId || item.endNodeId === lintel.endNodeId)) {
      if (!axis.arms.includes(arm)) axis.arms.push(arm);
      if (arm.wallId && !axis.walls.includes(arm.wallId)) axis.walls.push(arm.wallId);
    }
  }
  return axes.sort((a, b) => a.direction.localeCompare(b.direction) || (a.direction === 'x' ? b.at - a.at : a.at - b.at));
}

interface AxisDrawing {
  axis: ModelAxis; plan: ReportPlan; piers: readonly AnalyticalFrame[]; levels: readonly { id: string; elevation: number }[]; base: number;
  length(value: number): string;
}

/**
 * One axis as San Bartolomé draws it (Construcciones de Albañilería, Fig. 4.3): above, the axis in plan, turned to be read
 * along it, with its walls, the node of each at the centroid of its section, its rigid arms and its lintels; below, the
 * same axis in elevation, the walls as columns fixed at the base, the arms and lintels at each roof, and what each measures.
 */
export function axisSvg({ axis, plan, piers, levels, base, length }: AxisDrawing): string {
  // Turned a quarter, not mirrored, so that the elevation is the axis seen from below the plan.
  const along = (p: Point) => axis.direction === 'x' ? p.x : p.y, across = (p: Point) => axis.direction === 'x' ? p.y : -p.x;
  const own = plan.walls.filter((wall) => axis.walls.includes(wall.tag)), first = levels[0]?.id;
  const nodes = axis.walls.flatMap((tag) => { const pier = piers.find((item) => item.wallId === tag); return pier ? [{ tag, at: pier.start, color: analyticalColor(pier.kind) }] : []; });
  const points = [...own.flatMap((wall) => wall.points), ...nodes.map((node) => node.at), ...axis.lintels.flatMap((lintel) => [lintel.start, lintel.end])];
  const a0 = Math.min(...points.map(along)), a1 = Math.max(...points.map(along)), c0 = Math.min(...points.map(across)), c1 = Math.max(...points.map(across));
  const top = Math.max(...levels.map((level) => level.elevation)), height = top - base;
  // Whichever is drawn larger, in px to the metre, in the room a figure has on the page: the plan above the elevation, or beside it.
  const fit = (w: number, h: number) => Math.min(FIGURE.width / w, FIGURE.height / h);
  const layout = (text: number) => {
    const planWidth = a1 - a0 + 4.4 * text, elevationWidth = a1 - a0 + 11.4 * text;
    const besideScale = fit(planWidth + 2 * text + elevationWidth, Math.max(c1 - c0, height) + 7 * text), aboveScale = fit(Math.max(planWidth, elevationWidth), (c1 - c0) + height + 10 * text);
    return { planWidth, elevationWidth, beside: besideScale > aboveScale, scale: Math.max(besideScale, aboveScale) };
  };
  // The texts as large on the page in every figure, whatever the axis measures; twice, as they take room themselves.
  let text = Math.max(a1 - a0, height, c1 - c0, 4) / 27;
  for (let pass = 0; pass < 2; pass++) text = TEXT_PX / layout(text).scale;
  const { planWidth, elevationWidth, beside } = layout(text), unit = text / 15, margin = 2.2 * text;
  const shift = beside ? planWidth + 2 * text : 0;
  const planBottom = margin + (c1 - c0), elevationTop = beside ? margin + 1.5 * text : planBottom + 3.2 * text;
  const px = (p: Point) => round(along(p) - a0 + margin), py = (p: Point) => round(c1 - across(p) + margin);
  const ex = (value: number) => round(value - a0 + margin + shift), ez = (z: number) => round(elevationTop + top - z);
  const out: string[] = [];
  const label = (x: number, y: number, value: string, anchor = 'middle', color = COLORS.text, weight = 'normal') =>
    out.push(`<text x="${round(x)}" y="${round(y)}" font-family="${FONT}" font-size="${round(text)}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${value}</text>`);
  const line = (x1: number, y1: number, x2: number, y2: number, color: string, weight: number, dash = '') =>
    out.push(`<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${color}" stroke-width="${round(weight * unit)}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  const dot = (x: number, y: number, r: number, fill: string) => out.push(`<circle cx="${round(x)}" cy="${round(y)}" r="${round(r * unit)}" fill="${fill}" stroke="#000" stroke-width="${round(0.6 * unit)}"/>`);

  // The axis in plan: the walls around it faint, its own walls, arms and lintels.
  const inside = (wall: ReportPlan['walls'][number]) => wall.points.some((p) => along(p) >= a0 && along(p) <= a1 && across(p) >= c0 && across(p) <= c1);
  out.push(`<clipPath id="plan"><rect x="0" y="0" width="${round(a1 - a0 + 2 * margin)}" height="${round(planBottom + 0.5 * margin)}"/></clipPath><g clip-path="url(#plan)">`);
  for (const wall of plan.walls.filter((item) => inside(item) && !axis.walls.includes(item.tag))) out.push(`<polygon points="${wall.points.map((p) => `${px(p)},${py(p)}`).join(' ')}" fill="${COLORS.other}" stroke="#c8c8c8" stroke-width="${round(0.5 * unit)}"/>`);
  out.push('</g>');
  for (const wall of own) out.push(`<polygon points="${wall.points.map((p) => `${px(p)},${py(p)}`).join(' ')}" fill="${COLORS.wall}" stroke="${COLORS.wallLine}" stroke-width="${round(0.6 * unit)}"/>`);
  for (const arm of axis.arms.filter((item) => item.levelId === first)) line(px(arm.start), py(arm.start), px(arm.end), py(arm.end), COLORS.arm, 3.5);
  for (const lintel of axis.lintels.filter((item) => item.levelId === first)) line(px(lintel.start), py(lintel.start), px(lintel.end), py(lintel.end), COLORS.lintel, 3.5);
  for (const face of axis.lintels.filter((item) => item.levelId === first).flatMap((lintel) => [lintel.start, lintel.end])) dot(px(face), py(face), 2.4, '#ffffff');
  for (const node of nodes) { dot(px(node.at), py(node.at), 3.6, node.color); label(px(node.at) + 0.5 * text, py(node.at) - 0.5 * text, node.tag, 'start', COLORS.text, 'bold'); }
  label(margin, planBottom + 1.6 * text, 'Planta', 'start', '#595959');

  // The axis in elevation.
  for (const tag of axis.walls) {
    const ring = own.filter((wall) => wall.tag === tag).flatMap((wall) => wall.points), mine = piers.filter((pier) => pier.wallId === tag);
    if (!ring.length || !mine.length) continue;
    const from = Math.min(...ring.map(along)), to = Math.max(...ring.map(along)), high = Math.max(...mine.map((pier) => pier.end.z)), low = Math.min(...mine.map((pier) => pier.start.z));
    out.push(`<rect x="${ex(from)}" y="${ez(high)}" width="${round(to - from)}" height="${round(high - low)}" fill="${COLORS.wall}" stroke="${COLORS.wallLine}" stroke-width="${round(0.6 * unit)}"/>`);
  }
  for (const level of levels) { line(ex(a0) - 0.6 * text, ez(level.elevation), ex(a1) + 0.6 * text, ez(level.elevation), '#b0b0b0', 0.6, `${round(2 * unit)} ${round(2 * unit)}`); label(ex(a1) + 0.9 * text, ez(level.elevation) + 0.35 * text, level.id, 'start'); }
  for (const node of nodes) {
    const mine = piers.filter((pier) => pier.wallId === node.tag), high = Math.max(...mine.map((pier) => pier.end.z)), x = ex(along(node.at));
    line(x, ez(base), x, ez(high), node.color, 3.5);
    // Fixed at the base.
    out.push(`<path d="M${round(x - 0.9 * text)} ${ez(base)} H${round(x + 0.9 * text)}" stroke="${COLORS.support}" stroke-width="${round(1.6 * unit)}"/>`);
    for (let k = -2; k <= 2; k++) line(x + 0.4 * k * text, ez(base), x + 0.4 * k * text - 0.35 * text, ez(base) + 0.45 * text, COLORS.support, 0.8);
    label(x, ez(high) - 0.6 * text, node.tag, 'middle', COLORS.text, 'bold');
  }
  for (const arm of axis.arms) { const z = arm.start.z; if (!close(along(arm.start), along(arm.end))) line(ex(along(arm.start)), ez(z), ex(along(arm.end)), ez(z), COLORS.arm, 3.5); }
  for (const lintel of axis.lintels) line(ex(along(lintel.start)), ez(lintel.start.z), ex(along(lintel.end)), ez(lintel.end.z), COLORS.lintel, 3.5);
  for (const face of axis.lintels.flatMap((lintel) => [lintel.start, lintel.end])) dot(ex(along(face)), ez((face as Point & { z: number }).z), 2.2, '#ffffff');

  // What the arms and lintels measure along the axis, under it: node, face, face, node.
  const marks = [...nodes.map((node) => along(node.at)), ...axis.lintels.filter((lintel) => lintel.levelId === first).flatMap((lintel) => [along(lintel.start), along(lintel.end)])]
    .sort((a, b) => a - b).filter((value, index, all) => index === 0 || !close(value, all[index - 1]!));
  const row = ez(base) + 2.2 * text;
  for (const mark of marks) line(ex(mark), row - 0.5 * text, ex(mark), row + 0.5 * text, '#000', 0.7);
  if (marks.length > 1) line(ex(marks[0]!), row, ex(marks.at(-1)!), row, '#000', 0.7);
  marks.slice(1).forEach((mark, index) => {
    // Only what a bar spans is measured: between two walls with nothing joining them there is no bar.
    const from = marks[index]!, spans = (bar: AnalyticalFrame) => bar.levelId === first && Math.min(along(bar.start), along(bar.end)) <= from + 1e-3 && Math.max(along(bar.start), along(bar.end)) >= mark - 1e-3;
    const kind = axis.lintels.some(spans) ? COLORS.lintel : axis.arms.some(spans) ? COLORS.arm : undefined;
    if (!kind) return;
    const narrow = (mark - from) < 3.4 * text;
    label(ex((from + mark) / 2), row + (narrow && index % 2 ? 1.5 : -0.35) * text, length(mark - from), 'middle', kind);
  });
  // The height of each storey, at the right.
  const side = ex(a1) + 3.4 * text, steps = [base, ...levels.map((level) => level.elevation)];
  line(side, ez(steps[0]!), side, ez(steps.at(-1)!), '#000', 0.7);
  steps.forEach((z, index) => { line(side - 0.4 * text, ez(z), side + 0.4 * text, ez(z), '#000', 0.7); if (index) label(side + 0.6 * text, (ez(z) + ez(steps[index - 1]!)) / 2 + 0.35 * text, length(z - steps[index - 1]!), 'start'); });
  label(margin + shift, row + 2.6 * text, 'Elevación', 'start', '#595959');
  const width = shift + elevationWidth, total = Math.max(row + 3.4 * text, beside ? planBottom + 2.4 * text : 0);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(width)} ${round(total)}"><rect width="100%" height="100%" fill="#ffffff"/>${out.join('')}</svg>`;
}

/** How the analytical model of the project is defined, with its own figures: where each wall is, and how and where its rigid arms are drawn. */
export function modelingProcedure(document: ProjectDocument): { title: string; blocks: ProcedureBlock[] } {
  const { settings } = document, jobs = upToDateJobRecords(document), result: StructuralModelResult | undefined = jobs.model?.data, graph = result?.graph;
  if (!result || !graph) throw new Error('Genera el modelo estructural antes de exportar su procedimiento.');
  if (graph.panels?.length) throw new Error('El modelo es de láminas: no tiene columnas anchas ni brazos rígidos.');
  const numbers = new NumberFormatter(settings.numberFormat), format = createFormatter(createDisplayUnits(settings.units), numbers);
  const order = levelOrder(settings), l = format.unit('length'), length = (value: number) => format.quantity(value, 'length');
  const fixed = (value: number, decimals = 4) => (Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value).toFixed(decimals).replace('.', numbers.settings.decimalSeparator);
  const shown = (value: number) => format.toDisplay(value, 'length');
  const plan = planOf(jobs) as ReportPlan | undefined, piers = graph.frames.filter((frame) => frame.kind === 'wall-x' || frame.kind === 'wall-y');
  const blocks: ProcedureBlock[] = [], add = (...more: ProcedureBlock[]) => void blocks.push(...more);
  const levels = [...result.levels].sort((a, b) => a.elevation - b.elevation);

  add({ kind: 'heading', level: 1, text: '1. Pasos del modelado (método de columna ancha)' },
    { kind: 'paragraph', text: '1) Sección transformada de cada muro: muro, columnas de confinamiento y ala de los muros transversales, con el concreto transformado a albañilería (n = Ec/Em).' },
    { kind: 'paragraph', text: '2) Columna ancha: cada muro es una columna ubicada en el centroide de su sección transformada, con sus propiedades, y empotrada en la base.' },
    { kind: 'paragraph', text: '3) Brazos rígidos: en cada techo, desde el centroide hacia el dintel más próximo; hasta el borde del muro, o a lo largo del muro perpendicular hasta el eje del dintel.' },
    { kind: 'paragraph', text: '4) Dinteles: vigas entre los extremos de los brazos rígidos.' },
    { kind: 'paragraph', text: '5) Diafragma rígido: los nudos de cada techo se unen al nodo maestro, en el centro de masa.' },
    { kind: 'paragraph', text: 'Ref.: San Bartolomé, Construcciones de Albañilería, 4.5.1 y Fig. 4.3.' });

  // 2. Where each wall is.
  const { wallMaterial, lintelMaterial } = modelMaterials(settings.materials), [em, ec] = [wallMaterial.elasticModulus, lintelMaterial.elasticModulus];
  const flange = settings.transverseLengthFormula?.expression ?? DEFAULT_TRANSVERSE_LENGTH_EXPRESSION;
  add({ kind: 'heading', level: 1, text: '2. Ubicación de los muros' },
    { kind: 'paragraph', text: `Sección: muro, columnas y ala de cada muro transversal = ${flange}. n = Ec/Em = ${fixed(ec / em, 2)}.` },
    { kind: 'equation', parts: ['A = ½·Σ(xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ)        x̄ = ', { numerator: 'Σ(xᵢ + xᵢ₊₁)(xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ)', denominator: '6·A' }] },
    { kind: 'paragraph', text: 'Muro en X: x = x̄, y = eje del muro. Muro en Y: x = eje del muro, y = ȳ.' });
  const sections = [...result.sections].sort((p, q) => compareWallTags(p.tag, q.tag));
  const example = sections.find((section) => section.direction === 'x' && (section.real?.flanges.length || section.real?.columns.length)) ?? sections[0];
  if (example) {
    const along = example.direction === 'x', worked = polygonCentroid(example.polygon), node = piers.find((pier) => pier.wallId === example.tag)?.start ?? example.centroid;
    const real = example.real, colors = sectionColors(example, planObjects(settings));
    const members = real ? [...real.wall.map((ring) => ({ ring, color: colors.wall, kind: 'wall' as const })), ...real.flanges.map(({ handle, ring }) => ({ ring, color: colors.of(handle), kind: 'flange' as const })),
      ...real.columns.map(({ handle, ring }) => ({ ring, color: colors.of(handle), kind: 'column' as const }))] : [];
    const drawing = sectionSvg({ tag: example.tag, polygon: example.polygon, centroid: example.centroid, color: colors.wall, members }, { font: FONT, measure: length });
    const area = shown(1) ** 2 * worked.area, moment = shown(1) ** 3 * (along ? worked.sx : worked.sy);
    if (drawing) add({ kind: 'figure', svg: drawing, caption: `Muro ${example.tag} (${l})`, width: 0.7 });
    add({ kind: 'equation', parts: [`A = ${fixed(area)} ${l}²        ${along ? 'x̄' : 'ȳ'} = `, { numerator: fixed(moment), denominator: `6·${fixed(area)}` }, ` = ${fixed(shown(along ? worked.x : worked.y))} ${l}        nudo ${example.tag} = (${length(node.x)}; ${length(node.y)}) ${l}`] });
  }
  // The plan once when every level has the same, or each.
  const model = analyticalReportModel(graph), drawn = new Map<string, string>();
  for (const level of order) { const svg = plan ? modelPlanSvg(model, plan, level, { font: FONT }) : undefined; if (svg) drawn.set(level, svg); }
  const shape = (level: string) => graph.frames.filter((frame) => frame.levelId === level && frame.kind !== 'wall-x' && frame.kind !== 'wall-y').map((frame) => `${frame.kind}:${frame.start.x.toFixed(3)},${frame.start.y.toFixed(3)}:${frame.end.x.toFixed(3)},${frame.end.y.toFixed(3)}`).sort().join('|');
  const alike = order.filter((level) => drawn.has(level)), same = alike.every((level) => shape(level) === shape(alike[0]!));
  for (const level of same ? alike.slice(0, 1) : alike) add({ kind: 'figure', svg: drawn.get(level)!, caption: `Planta${same && alike.length > 1 ? ` ${levelsText(alike, order)}` : ` ${level}`}` });

  // 3. How and where the arms go, axis by axis.
  add({ kind: 'heading', level: 1, text: '3. Brazos rígidos' },
    { kind: 'paragraph', text: 'Colores del modelo: muro en X azul, muro en Y naranja, brazo rígido gris, dintel verde.' });
  if (plan) {
    const grids = (settings.grids ?? []) as readonly { start: Point; end: Point; label: string }[];
    for (const axis of modelAxes(graph.frames)) {
      // The grid line the axis is on, when there is one: a line of constant y for an axis in X.
      const grid = grids.find((item) => axis.direction === 'x' ? close(item.start.y, item.end.y) && close(item.start.y, axis.at) : close(item.start.x, item.end.x) && close(item.start.x, axis.at));
      const name = `${grid ? `Eje ${grid.label}` : 'Eje'} (${axis.direction === 'x' ? 'y' : 'x'} = ${length(axis.at)} ${l})`;
      add({ kind: 'figure', svg: axisSvg({ axis, plan, piers, levels, base: graph.baseElevation, length }), height: FIGURE.height,
        caption: name });
    }
  }

  // 4. The floors.
  add({ kind: 'heading', level: 1, text: '4. Diafragma rígido y base' },
    { kind: 'paragraph', text: `Nodo maestro en el centro de masa: ${graph.masters.map((master) => `${master.levelId} (${length(master.x)}; ${length(master.y)})`).join(', ')} ${l}. Base empotrada.` });
  return { title: `Procedimiento de modelado - ${settings.id || 'proyecto'}`, blocks };
}
