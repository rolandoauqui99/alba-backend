import { LayerCatalog } from '@app-alba/editor-core';
import { distinctColors, paletteColors } from './distinctColors.js';
import { drawingLayers, entityLayer } from './drawingLayers.js';
import { planObjects, sameTag } from './geometry.js';
import type { ProjectSettings } from './ProjectDocument.js';

const PREFIX = 'tributary:';
const DEFAULT_LAYER = '0';
const GENERATED_LAYER = 'Trib ';

/** The layer of a wall's tributary areas is kept by wall: the areas themselves are renumbered by every calculation. */
export function tributaryLayerId(settings: ProjectSettings, supportTag: string): string {
  const wall = planObjects(settings).find((object) => object.category === 'wall' && sameTag(object.name, supportTag));
  return PREFIX + (wall?.handle ?? supportTag.trim());
}

/** The layer the tributary areas of a support are on. */
export function tributaryLayerOf(settings: ProjectSettings, supportTag: string): string {
  return entityLayer(settings, tributaryLayerId(settings, supportTag), DEFAULT_LAYER);
}

/** Those assignments are worth keeping while the wall stands, even with no current areas to draw. */
export function retainedTributaryAssignments(settings: ProjectSettings): Readonly<Record<string, string>> {
  const handles = new Set(planObjects(settings).map((object) => object.handle));
  return Object.fromEntries(Object.entries(drawingLayers(settings).assignments).filter(([id]) => id.startsWith(PREFIX) && handles.has(id.slice(PREFIX.length))));
}

type LayerState = ReturnType<typeof drawingLayers>;

/** The layers some wall's tributary areas are on. */
function areaLayers(layers: LayerState): LayerState['layers'] {
  const names = new Set(Object.entries(layers.assignments).filter(([id, name]) => id.startsWith(PREFIX) && name !== DEFAULT_LAYER).map(([, name]) => name));
  return layers.layers.filter((layer) => names.has(layer.name));
}

const isGenerated = ({ name }: { name: string }): boolean => name.startsWith(GENERATED_LAYER);

/** Colours for so many layers: among the project's palette when it has one, else as far apart as can be from those taken. */
function layerColors(settings: ProjectSettings, count: number, taken: readonly string[], random?: () => number): readonly string[] {
  const palette = settings.tributaryPalette ?? [];
  return palette.length ? paletteColors(count, palette, random) : distinctColors(count, taken, random);
}

/** A layer of its own for each wall whose areas are on no layer yet, with a colour apart from each other and from those already used. */
export function withWallTributaryLayers(settings: ProjectSettings, supportTags: readonly string[]): ProjectSettings {
  let layers = drawingLayers(settings);
  const layerNamed = (name: string) => layers.layers.find((layer) => layer.name.toLowerCase() === name.toLowerCase());
  const waiting = [...new Set(supportTags)].map((tag) => ({ id: tributaryLayerId(settings, tag), name: GENERATED_LAYER + tag }))
    .filter(({ id }) => (layers.assignments[id] ?? DEFAULT_LAYER) === DEFAULT_LAYER);
  const inUse = areaLayers(layers).map((layer) => layer.color);
  const existing = waiting.map(({ name }) => layerNamed(name)?.color);
  const colors = [...layerColors(settings, waiting.filter(({ name }) => !layerNamed(name)).length, [...inUse, ...existing].filter((color): color is string => !!color))];
  for (const { id, name } of waiting) {
    if (!layerNamed(name)) layers = new LayerCatalog(layers).add(name, colors.shift()!);
    layers = new LayerCatalog(layers).assign([id], layerNamed(name)!.name);
  }
  return { ...settings, drawingLayers: layers };
}

export type TributaryLayerColors = Readonly<Record<string, string>>;

export function tributaryLayerColors(settings: ProjectSettings): TributaryLayerColors {
  return Object.fromEntries(drawingLayers(settings).layers.filter(isGenerated).map((layer) => [layer.name, layer.color]));
}

/** Another combination for the generated layers: among the palette, or apart from the colours of the layers the user placed the areas on. */
export function shuffledTributaryLayerColors(settings: ProjectSettings, random: () => number = Math.random): TributaryLayerColors {
  const layers = drawingLayers(settings), generated = layers.layers.filter(isGenerated);
  const colors = layerColors(settings, generated.length, areaLayers(layers).filter((layer) => !isGenerated(layer)).map((layer) => layer.color), random);
  return Object.fromEntries(generated.map((layer, index) => [layer.name, colors[index]!]));
}

/** The project with this palette for the tributary areas; with none, back to colours as far apart as can be. */
export function withTributaryPalette(settings: ProjectSettings, palette: readonly string[]): ProjectSettings {
  const { tributaryPalette: _previous, ...rest } = settings;
  return palette.length ? { ...rest, tributaryPalette: palette } : rest;
}

/** Layers that are no longer there are passed over. */
export function withTributaryLayerColors(settings: ProjectSettings, colors: TributaryLayerColors): ProjectSettings {
  const layers = drawingLayers(settings);
  return { ...settings, drawingLayers: layers.layers.filter((layer) => colors[layer.name]).reduce((state, layer) => new LayerCatalog(state).update(layer.name, colors[layer.name]!), layers) };
}

interface TributaryRecord { runId: string; data: { plan?: { tributary?: readonly { supportTag: string }[] } } }

/** Projects saved when each area had its own entry, tied to its run: carried over to its wall, the unreachable ones dropped. */
export function tributaryLayersByWall(settings: ProjectSettings, records: readonly (TributaryRecord | undefined)[]): ProjectSettings {
  const saved = settings.drawingLayers;
  const stale = Object.keys(saved?.assignments ?? {}).filter((id) => id.startsWith(PREFIX) && id.includes('/'));
  if (!saved || !stale.length) return settings;
  const assignments = Object.fromEntries(Object.entries(saved.assignments).filter(([id]) => !stale.includes(id)));
  for (const id of stale) {
    const [runId, index] = id.slice(PREFIX.length).split('/');
    const cell = records.find((record) => record?.runId === runId)?.data.plan?.tributary?.[Number(index)];
    if (cell) assignments[tributaryLayerId(settings, cell.supportTag)] ??= saved.assignments[id]!;
  }
  return { ...settings, drawingLayers: { ...saved, assignments } };
}
