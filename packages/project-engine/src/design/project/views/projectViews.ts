import type { Point } from '@app-alba/editor-core';
import type { EditorTransaction } from '../editor/ProjectEditor.js';
import { planObjects } from '../geometry.js';
import type { ProjectSettings } from '../ProjectDocument.js';
import { gridAxis, gridsOf } from '../references/structuralGrids.js';

export type ViewKind = 'plan' | 'elevation' | 'section' | 'iso' | 'custom3d' | 'analytical';

/** A way of looking at the one model: it holds what to show and from where, never a copy of what is shown. */
export interface ProjectView {
  id: string;
  name: string;
  kind: ViewKind;
  levelId?: string;
  /** The line of a section or an elevation, looked at towards its left; what lies within `depth` is seen. */
  cut?: { a: Point; b: Point; depth: number };
  /** An elevation along a structural axis, by its id: its line is the axis's, wherever the axis is moved. */
  grid?: string;
  /** An elevation from one side of the building, by that side. */
  side?: ElevationSide;
  /** Named direction of a 3D view. */
  direction?: 'iso' | 'plan' | 'front' | 'side';
  /** Categories shown; absent, all. */
  categories?: readonly string[];
  opacity?: number;
  /** What a 3D view displays. */
  display?: 'physical' | 'analytical' | 'deformed' | 'modes';
  /** What a view of the model shows besides it, by the id of a registered content: the results of a step, say. */
  content?: string;
  style?: 'shaded' | 'lines';
  /** Scale denominator for documents; the screen zooms freely. */
  scale?: number;
  labels?: boolean;
  templateId?: string;
}

/** The views that have a tab, in their order: one view to a tab. */
export interface ViewLayout { open: readonly string[] }

/** Reusable ways of showing: what each view takes when it is applied. */
export interface ViewTemplate { id: string; name: string; categories?: readonly string[]; opacity?: number; display?: NonNullable<ProjectView['display']>; style?: NonNullable<ProjectView['style']>; labels?: boolean }
export const VIEW_TEMPLATES: readonly ViewTemplate[] = [
  { id: 'structural-plan', name: 'Planta estructural', categories: ['wall', 'column', 'frame-column', 'beam', 'brace', 'lintel', 'sill', 'slab'], labels: true },
  { id: 'physical', name: 'Modelo físico', display: 'physical', opacity: 1, style: 'shaded' },
  { id: 'analytical', name: 'Modelo analítico', display: 'analytical', style: 'lines' },
  { id: 'loads', name: 'Cargas', categories: ['slab'], display: 'physical', opacity: 1, labels: true },
  { id: 'results', name: 'Resultados', display: 'analytical', style: 'lines', labels: true },
  { id: 'deformed', name: 'Deformadas', display: 'deformed', opacity: 1 },
  { id: 'modes', name: 'Modos de vibración', display: 'modes', opacity: 1 },
];

/** A view saved while step 8 had views of its own kind is now a plan that shows that content. */
const current = (view: ProjectView): ProjectView => {
  const saved = view as Omit<ProjectView, 'kind' | 'display'> & { kind: string; display?: string };
  if (saved.kind === 'confinement') return { ...saved, kind: 'plan', content: 'confinement' } as ProjectView;
  if (saved.display === 'confinement') { const { display: _display, ...rest } = saved; return { ...rest, kind: 'plan', levelId: rest.levelId, content: 'confinement' } as ProjectView; }
  return view;
};
export const viewsOf = (settings: ProjectSettings): readonly ProjectView[] => (settings.views ?? []).map(current);
// A layout saved when views could also stand side by side keeps only its tabs.
export const layoutOf = (settings: ProjectSettings): ViewLayout => ({ open: settings.viewLayout?.open ?? [] });

const uniqueName = (settings: ProjectSettings, name: string) => { const used = new Set(viewsOf(settings).map((item) => item.name)); if (!used.has(name)) return name; let n = 2; while (used.has(`${name} (${n})`)) n++; return `${name} (${n})`; };

/** Adds a view and opens it. Views are saved, but no calculation reads them. */
export function prepareViewAdd(base: ProjectSettings, view: Omit<ProjectView, 'id'>, id: string = crypto.randomUUID()): EditorTransaction {
  if (view.kind === 'plan' && !base.building.levels.some((level) => level.id === view.levelId)) throw new Error('La planta necesita un nivel existente.');
  if ((view.kind === 'section' || view.kind === 'elevation')) {
    const cut = viewCut(base, view);
    if (!cut || !(Math.hypot(cut.b.x - cut.a.x, cut.b.y - cut.a.y) > 1e-6)) throw new Error('El corte necesita una línea con longitud.');
    if (!(cut.depth > 0)) throw new Error('La profundidad del corte debe ser positiva.');
  }
  const created: ProjectView = { ...view, id, name: uniqueName(base, view.name) }, layout = layoutOf(base);
  return { base, next: { ...base, views: [...viewsOf(base), created], viewLayout: { ...layout, open: [...layout.open, id] } }, sections: ['references'] };
}

export function prepareViewUpdate(base: ProjectSettings, id: string, patch: Partial<Omit<ProjectView, 'id'>>): EditorTransaction {
  if (!viewsOf(base).some((item) => item.id === id)) throw new Error('La vista ya no existe.');
  return { base, next: { ...base, views: viewsOf(base).map((item) => item.id === id ? { ...item, ...patch } : item) }, sections: ['references'] };
}

/** What a view of the model shows besides it: a registered content by its id, or the model alone. */
export function prepareViewContent(base: ProjectSettings, id: string, content: string | undefined): EditorTransaction {
  if (!viewsOf(base).some((item) => item.id === id)) throw new Error('La vista ya no existe.');
  return { base, next: { ...base, views: viewsOf(base).map((item) => { if (item.id !== id) return item; const { content: _content, ...rest } = item; return content ? { ...rest, content } : rest; }) }, sections: ['references'] };
}

export function prepareViewRemove(base: ProjectSettings, id: string): EditorTransaction {
  const layout = layoutOf(base), { views: _views, ...rest } = base, views = viewsOf(base).filter((item) => item.id !== id);
  return { base, next: { ...rest, ...(views.length ? { views } : {}), viewLayout: { ...layout, open: layout.open.filter((item) => item !== id) } } as ProjectSettings, sections: ['references'] };
}


export function prepareTemplate(base: ProjectSettings, id: string, templateId: string): EditorTransaction {
  const template = VIEW_TEMPLATES.find((item) => item.id === templateId);
  if (!template) throw new Error('La plantilla no existe.');
  const { id: _id, name: _name, ...patch } = template;
  return prepareViewUpdate(base, id, { ...patch, templateId });
}

/** The four elevations of the building: each a line at one side of its extent, looking across it. */
/** How far from an axis what stands on it may lie: the walls of one line, within a thickness of it. */
const AXIS_BAND = 0.3;

/**
 * The line of an elevation along an axis: the axis read in increasing X or Y, the band of the walls on it in sight,
 * and nothing behind. Undefined once the axis is gone.
 */
export function axisCut(settings: ProjectSettings, gridId: string): NonNullable<ProjectView['cut']> | undefined {
  const grid = gridsOf(settings).find((item) => item.id === gridId);
  if (!grid) return undefined;
  const axis = gridAxis(grid), forward = axis.x > 1e-9 || (Math.abs(axis.x) <= 1e-9 && axis.y > 0);
  const [a, b] = forward ? [grid.start, grid.end] : [grid.end, grid.start], way = forward ? 1 : -1, normal = { x: -axis.y * way, y: axis.x * way };
  const back = (point: Point) => ({ x: point.x - normal.x * AXIS_BAND, y: point.y - normal.y * AXIS_BAND });
  return { a: back(a), b: back(b), depth: 2 * AXIS_BAND };
}

/** The line a view of a section or an elevation is drawn along: its axis's, if it follows one; else its own. */
export function viewCut(settings: ProjectSettings, view: Pick<ProjectView, 'cut' | 'grid'>): ProjectView['cut'] {
  return view.grid ? axisCut(settings, view.grid) : view.cut;
}

export type ElevationSide = 'north' | 'south' | 'east' | 'west';
export const ELEVATION_SIDES: Readonly<Record<ElevationSide, string>> = { north: 'Norte', south: 'Sur', east: 'Este', west: 'Oeste' };

/** What an elevation looks at: one side of the building, or a structural axis by its id. */
export type ElevationChoice = { side: ElevationSide } | { grid: string };
/** What an elevation looks at, as it is held: undefined for one drawn along a line of its own. */
export const elevationChoice = (view: Pick<ProjectView, 'side' | 'grid'>): ElevationChoice | undefined => view.grid ? { grid: view.grid } : view.side ? { side: view.side } : undefined;

/** An elevation of a side or of an axis, named after it. */
export function elevationView(settings: ProjectSettings, choice: ElevationChoice): Omit<ProjectView, 'id'> {
  if ('grid' in choice) { const grid = gridsOf(settings).find((item) => item.id === choice.grid); if (!grid) throw new Error('El eje ya no existe.'); return { name: `Elevación del eje ${grid.label}`, kind: 'elevation', grid: grid.id }; }
  return { name: `Elevación ${ELEVATION_SIDES[choice.side].toLowerCase()}`, kind: 'elevation', side: choice.side, cut: elevationCut(settings, choice.side) };
}

/** An elevation turned to look at another side or axis: its line, depth and name are those of what it now looks at. */
export function prepareElevationChoice(base: ProjectSettings, id: string, choice: ElevationChoice): EditorTransaction {
  const view = viewsOf(base).find((item) => item.id === id);
  if (view?.kind !== 'elevation') throw new Error('La vista ya no existe.');
  const { grid: _grid, side: _side, cut: _cut, ...kept } = view, next = elevationView(base, choice);
  const others = { ...base, views: viewsOf(base).filter((item) => item.id !== id) };
  return { base, next: { ...base, views: viewsOf(base).map((item) => item.id === id ? { ...kept, ...next, name: uniqueName(others, next.name) } : item) }, sections: ['references'] };
}

export function elevationCut(settings: ProjectSettings, side: ElevationSide): NonNullable<ProjectView['cut']> {
  const points = planObjects(settings).filter((item) => !item.excluded).flatMap((item) => item.points);
  if (!points.length) throw new Error('No hay nada que mirar todavía.');
  const x0 = Math.min(...points.map((p) => p.x)) - 1, x1 = Math.max(...points.map((p) => p.x)) + 1, y0 = Math.min(...points.map((p) => p.y)) - 1, y1 = Math.max(...points.map((p) => p.y)) + 1;
  const depth = side === 'north' || side === 'south' ? y1 - y0 : x1 - x0;
  if (side === 'south') return { a: { x: x0, y: y0 }, b: { x: x1, y: y0 }, depth };
  if (side === 'north') return { a: { x: x1, y: y1 }, b: { x: x0, y: y1 }, depth };
  if (side === 'west') return { a: { x: x0, y: y1 }, b: { x: x0, y: y0 }, depth };
  return { a: { x: x1, y: y0 }, b: { x: x1, y: y1 }, depth };
}
