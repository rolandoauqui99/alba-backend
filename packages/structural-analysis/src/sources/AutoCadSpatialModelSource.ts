import { effectiveWallFlangeLength } from '@app-alba/peru-rne';
import { frameMember, type FrameCategory, type FrameSectionInput } from '@app-alba/structural-core';
import type { SpatialFrameInput, SpatialStairInput, SpatialStairSupportInput } from '@app-alba/structural-core/domain/types';
import type {TransverseLengthLimiter} from '@app-alba/analysis-core/analysis/TransverseLength';
import { requiredLintelDepth, requiredSillHeight, type SectionPlacement } from '@app-alba/analysis-core';
import type { GeometryQuery as CadGeometry } from '@app-alba/analysis-core';
import { WallFusionService, resolveEndWalls, lintelFaces, PolygonOps, centroid, mainAxisAngle, minWidth, ringArea, segmentDistance, toSegments, toRing, type GeometrySelector, type RawGeometry, type Ring, type WallFusionResult } from '@app-alba/analysis-core';

import type {
  AnalysisDirection,
  ElasticMaterial,
  SpatialLevelInput,
  SpatialLoadCaseInput,
  SpatialWideColumnAnalysisInput,
  SoleraInput,
  Point2,
} from '@app-alba/structural-core/domain/types';
import { WallSupportedFrameDimensions } from '@app-alba/structural-core/geometry/WallSupportedFrameDimensions';
import { polygonFrameSection } from '@app-alba/structural-core/geometry/PolygonFrameSection';
import type { ShellEdgeColumn } from '@app-alba/structural-core/assembly/SpatialShellModelAssembler';

export interface AutoCadStructuralSources {
  wallsX: GeometrySelector;
  wallsY: GeometrySelector;
  lintels?: GeometrySelector;
  sills?: GeometrySelector;
  columns?: GeometrySelector;
  /** Frame members: columns of a frame (not confinement columns), beams and braces. */
  frameColumns?: GeometrySelector;
  beams?: GeometrySelector;
  braces?: GeometrySelector;
}

/** A frame member's section and material, by handle; omitted, a rectangle of the drawing and the frames' material. */
export type FrameMemberOptions = Readonly<Record<string, { section?: FrameSectionInput; material?: ElasticMaterial }>>;

export interface AutoCadSpatialModelSourceInput {
  id: string;
  sources: AutoCadStructuralSources;
  levels: readonly SpatialLevelInput[];
  loadCases: readonly SpatialLoadCaseInput[];
  wallMaterial: ElasticMaterial;
  /** Walls of another material than wallMaterial (concrete placas), by drawing handle. */
  wallMaterials?: Readonly<Record<string, ElasticMaterial>>;
  /** The storeys of the objects that are not on all of them, by handle. */
  objectLevels?: Readonly<Record<string, readonly string[]>>;
  /** Frame members' own sections and materials; their default material is lintelMaterial (the concrete). */
  frameMembers?: FrameMemberOptions;
  lintelMaterial: ElasticMaterial;
  solera?: SoleraInput;
  /** The depth of each lintel, by handle; a lintel without one stops the model naming it. */
  lintelDepths: Readonly<Record<string, number>>;
  sillHeight?: number;
  /** The sills built with the walls, by handle, analysed with them; the others, isolated by their joints, are not in the model. */
  integratedSills?: readonly string[];
  /** The stairs that are part of the structure, resting on walls by handle; their bars of the concrete, lintelMaterial. */
  stairs?: readonly SourceStairInput[];
  /** The heights of the sills that have their own, by handle; the others stand to sillHeight. */
  sillHeights?: Readonly<Record<string, number>>;
  slabThickness?: number;
  baseElevation?: number;
  contactTolerance?: number;
  geometryTolerance?: number;
  rigidArmTapTolerance?: number;
  outOfPlaneStiffnessRatio?: number;
  transverseLengthLimiter?: TransverseLengthLimiter;
  captureTransformationTrace?: boolean;
  /** How flanges and transformed columns are laid across each wall; 'adjacent' by default. */
  sectionPlacement?: SectionPlacement;
  /**
   * The slab that collaborates with each lintel: the slab panels of the plan, each with the thickness of flange it gives,
   * and how many thicknesses wide each flange is. Absent, every lintel is its rectangle alone.
   */
  lintelSlab?: { perSide: number; slabs: readonly { ring: Ring; thickness: number }[]; torsion?: 'section' | 'rectangles' };
}

/** Whether a point lies inside a ring. */
function insideRing(point: { x: number; y: number }, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export interface AutoCadSpatialModelLoadResult {
  input: SpatialWideColumnAnalysisInput;
  warnings: readonly string[];
  coverage: AutoCadStructuralCoverage;
  /** The same transformed sections used to assemble wall stiffness, for drawing and reporting. */
  sectionResults: { x: WallFusionResult[]; y: WallFusionResult[] };
  /**
   * The confinement columns as drawn, their outlines and concrete, for a model of the walls as shells: in one of piers
   * they are in the transformed sections.
   */
  columns: SourceColumn[];
}

/**
 * A stair as the plan gives it: in the storeys it stands in, each strip's centre line from one support to another,
 * point by point at its share of the storey's height; each support a wall or a lintel by drawing handle, or the ground.
 */
export type SourceStairSupport = { handle: string } | { ground: true };
export interface SourceStairInput {
  id: string;
  levels: readonly string[];
  width: number;
  waist: number;
  strips: readonly { points: readonly { x: number; y: number; rise: number }[]; start: SourceStairSupport; end: SourceStairSupport }[];
}

export interface SourceColumn { id: string; outline: readonly Point2[]; material: ElasticMaterial; levels?: readonly string[] }

/** The columns at the walls' edges as a model of shells takes them: where each stands, how large, its outline's section. */
export function shellEdgeColumns(columns: readonly SourceColumn[]): ShellEdgeColumn[] {
  return columns.map(({ id, outline, material, levels }) => {
    const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
    return { id, at: centroid([...outline]), size: { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) },
      section: polygonFrameSection(outline, `Columna ${id}`), material, ...(levels ? { levels } : {}) };
  });
}

export interface AutoCadSpatialModelingInput extends Omit<AutoCadSpatialModelSourceInput, 'levels' | 'loadCases'> {
  /** Full story heights, in metres (including the floor/slab depth if applicable). */
  stories: readonly { id: string; height: number }[];
  /** Diaphragm master reference; defaults to the wall-plan bounding-box centre, not a calculated mass centre. */
  diaphragmReference?: Point2;
}

export interface AutoCadStructuralCoverage {
  sourceSillCount?: number;
  analyticalSillCount?: number;
  sourceWallCount: number;
  sourceLintelCount: number;
  analyticalWallCount: number;
  analyticalLintelCount: number;
}

interface ResolvedWall {
  id: string;
  direction: AnalysisDirection;
  reference: RawGeometry;
  sectionPolygon: Ring;
}

/** Converts tagged AutoCAD plan geometry into the solver-neutral 3D model input. */
export class AutoCadSpatialModelSource {
  public static async loadForModeling(query: CadGeometry, options: AutoCadSpatialModelingInput): Promise<AutoCadSpatialModelLoadResult> {
    const { stories, diaphragmReference, ...sourceOptions } = options;
    if (!stories.length || stories.some(story => !story.id.trim() || !(story.height > 0) || !Number.isFinite(story.height))) {
      throw new Error('Modeling requires named stories with finite positive heights.');
    }
    const snapshot = (selector: GeometrySelector): GeometrySelector => {
      let cached: Promise<RawGeometry[]> | undefined;
      return { resolve: client => cached ??= selector.resolve(client), describe: () => selector.describe(),
        resolveLabels: client => selector.resolveLabels(client) };
    };
    const sources: AutoCadStructuralSources = {
      wallsX: snapshot(options.sources.wallsX), wallsY: snapshot(options.sources.wallsY),
      ...(options.sources.lintels ? { lintels: snapshot(options.sources.lintels) } : {}),
      ...(options.sources.sills ? { sills: snapshot(options.sources.sills) } : {}),
      ...(options.sources.columns ? { columns: snapshot(options.sources.columns) } : {}),
      ...(options.sources.frameColumns ? { frameColumns: snapshot(options.sources.frameColumns) } : {}),
      ...(options.sources.beams ? { beams: snapshot(options.sources.beams) } : {}),
      ...(options.sources.braces ? { braces: snapshot(options.sources.braces) } : {}),
    };
    const walls = (await Promise.all([sources.wallsX.resolve(query), sources.wallsY.resolve(query),
      sources.frameColumns?.resolve(query) ?? [], sources.beams?.resolve(query) ?? []])).flat();
    const points = walls.flatMap(wall => wall.points);
    if (!points.length) throw new Error('No wall geometry was found for modeling.');
    const reference = diaphragmReference ?? {
      x: (Math.min(...points.map(point => point.x)) + Math.max(...points.map(point => point.x))) / 2,
      y: (Math.min(...points.map(point => point.y)) + Math.max(...points.map(point => point.y))) / 2,
    };
    let elevation = options.baseElevation ?? 0;
    const levels = stories.map(story => ({ id: story.id, elevation: elevation += story.height, centerOfMass: reference }));
    return this.load(query, { ...sourceOptions, sources, levels, loadCases: [] });
  }

  public static async load(query: CadGeometry, options: AutoCadSpatialModelSourceInput): Promise<AutoCadSpatialModelLoadResult> {
    validateOptions(options);
    // An object on no storey of the model is none of it: what stands on the roof alone (a stair box) reaches it as load.
    const storeys = new Set(options.levels.map((level) => level.id));
    const inModel = (items: readonly RawGeometry[]) => items.filter((item) => !options.objectLevels?.[item.handle] || options.objectLevels[item.handle]!.some((id) => storeys.has(id)));
    const resolved = (selector: { resolve(query: CadGeometry): Promise<readonly RawGeometry[]> } | undefined) => selector ? selector.resolve(query).then(inModel) : Promise.resolve([]);
    const { sources } = options;
    const [wallsX, wallsY, lintels, columns, sills, frameColumns, beams, braces] = await Promise.all([
      resolved(sources.wallsX), resolved(sources.wallsY), resolved(sources.lintels), resolved(sources.columns),
      resolved(sources.sills), resolved(sources.frameColumns), resolved(sources.beams), resolved(sources.braces),
    ]);
    const hasFrames = frameColumns.length + beams.length + braces.length > 0;
    assertSectionContours([
      { role: 'Muros X', source: options.sources.wallsX, geometries: wallsX },
      { role: 'Muros Y', source: options.sources.wallsY, geometries: wallsY },
      { role: 'Dinteles', source: options.sources.lintels, geometries: lintels },
      { role: 'Columnas', source: options.sources.columns, geometries: columns },
      { role: 'Alfeizares', source: options.sources.sills, geometries: sills },
    ]);
    if (!hasFrames && (wallsX.length === 0 || wallsY.length === 0)) throw new Error('AutoCAD must provide at least one wall in X and one wall in Y.');
    const all = [...wallsX, ...wallsY, ...lintels, ...sills, ...frameColumns, ...beams, ...braces];
    const tags = await readTags(query, all);
    const warnings: string[] = [];
    const limiter = options.transverseLengthLimiter ?? defaultTransverseLengthLimiter;
    const contactTolerance = options.contactTolerance ?? 0.02;
    const groups = {
      x: resolveWalls(wallsX, wallsY, columns, 'x', tags, limiter, contactTolerance, warnings, options),
      y: resolveWalls(wallsY, wallsX, columns, 'y', tags, limiter, contactTolerance, warnings, options),
    };
    const resolvedWalls = [...groups.x.walls, ...groups.y.walls];
    assertUniqueWallTags(resolvedWalls);
    const wallInputs = resolvedWalls.map((wall) => ({
      id: wall.id,
      direction: wall.direction,
      sectionPolygon: wall.sectionPolygon,
      physicalPolygon: toRing(wall.reference),
      material: wallMaterialOf(wall.reference, options),
      ...(options.objectLevels?.[wall.reference.handle] ? { levels: options.objectLevels[wall.reference.handle]! } : {}),
    }));
    // A member spanning two walls exists where it and both of them do.
    const standsOn = (handle: string, levelId: string) => !options.objectLevels?.[handle] || options.objectLevels[handle]!.includes(levelId);
    const dimensions = new WallSupportedFrameDimensions();
    const lintelIdByHandle = new Map(lintels.map((geometry) => [
      geometry.handle,
      structuralId(geometry, tags, 'lintel', warnings),
    ]));
    assertUniqueIds([...lintelIdByHandle.values()], 'AutoCAD lintel tag');
    // The slab beside each lintel, a little past each of its long faces: its thickness there, 0 where there is none.
    const slabBeside = (geometry: RawGeometry, width: number, direction: 'x' | 'y'): [number, number] => {
      const slabs = options.lintelSlab?.slabs ?? [], c = centroid(toRing(geometry)), reach = width / 2 + Math.max(contactTolerance, 0.01);
      const at = (sign: -1 | 1) => direction === 'x' ? { x: c.x, y: c.y + sign * reach } : { x: c.x + sign * reach, y: c.y };
      const thickness = (point: { x: number; y: number }) => slabs.find((slab) => insideRing(point, slab.ring))?.thickness ?? 0;
      return [thickness(at(-1)), thickness(at(1))];
    };
    const lintelIdsByHandle = new Map<string, string[]>();
    const lintelInputs = lintels.flatMap((geometry) => {
      const direction = directionOf(geometry);
      const { startFace, endFace } = lintelFaces(geometry, direction);
      const pair = resolveEndWalls(startFace, endFace, resolvedWalls, direction, minWidth(toRing(geometry)), contactTolerance);
      if (!pair) {
        throw new Error(`Lintel ${geometry.handle} cannot be connected to a wall at both ends. Check its layer, alignment and support geometry.`);
      }
      const baseId = lintelIdByHandle.get(geometry.handle)!;
      const width = dimensions.lintelWidth(toRing(pair[0].reference), toRing(pair[1].reference));
      const sides = options.lintelSlab ? slabBeside(geometry, width, direction) : undefined;
      const torsion = options.lintelSlab?.torsion;
      const slab = sides && sides.some((thickness) => thickness > 0) ? { perSide: options.lintelSlab!.perSide, sides, ...(torsion === 'rectangles' ? { torsion } : {}) } : undefined;
      const standing = options.levels.filter((level) => standsOn(geometry.handle, level.id) && standsOn(pair[0].reference.handle, level.id) && standsOn(pair[1].reference.handle, level.id));
      lintelIdsByHandle.set(geometry.handle, standing.map((level) => `${baseId}:${level.id}`));
      return standing.map((level) => ({
        id: `${baseId}:${level.id}`,
        levelId: level.id,
        direction,
        wallAId: pair[0].id,
        wallBId: pair[1].id,
        startFace,
        endFace,
        width,
        depth: requiredLintelDepth(geometry.handle, options.lintelDepths, baseId),
        material: options.lintelMaterial,
        ...(slab ? { slab } : {}),
      }));
    });
    const expectedLintelCount = lintelInputs.length;
    const integrated = new Set(options.integratedSills ?? []);
    const sillInputs = sills.filter(geometry => integrated.has(geometry.handle)).flatMap(geometry => {
      const height = requiredSillHeight(geometry.handle, options);
      const direction = directionOf(geometry), faces = lintelFaces(geometry, direction);
      const pair = resolveEndWalls(faces.startFace, faces.endFace, resolvedWalls, direction, minWidth(toRing(geometry)), contactTolerance);
      if (!pair) throw new Error(`Alfeizar ${geometry.handle}: debe contactar dos muros.`);
      const widths = pair.map(wall => minWidth(toRing(wall.reference)));
      if (Math.abs(widths[0]! - widths[1]!) > 1e-4 || Math.abs(minWidth(toRing(geometry)) - widths[0]!) > 1e-4) {
        throw new Error(`Alfeizar ${geometry.handle}: su espesor y los de ambos muros deben coincidir.`);
      }
      const tag = structuralId(geometry, tags, 'sill', warnings);
      // The slab beside it, as beside a lintel: what collaborates with the beam it sits on.
      const sides = options.lintelSlab ? slabBeside(geometry, widths[0]!, direction) : undefined, torsion = options.lintelSlab?.torsion;
      const slab = sides && sides.some((thickness) => thickness > 0) ? { perSide: options.lintelSlab!.perSide, sides, ...(torsion === 'rectangles' ? { torsion } : {}) } : undefined;
      return options.levels.filter(level => standsOn(geometry.handle, level.id) && standsOn(pair[0].reference.handle, level.id) && standsOn(pair[1].reference.handle, level.id)).map(level => ({ id: `${tag}:${level.id}`, tag, levelId: level.id, direction,
        wallAId: pair[0].id, wallBId: pair[1].id, ...faces, width: widths[0]!, depth: height,
        height, material: options.wallMaterial, ...(slab ? { slab } : {}) }));
    });
    assertUniqueIds(sillInputs.map(sill => sill.id), 'AutoCAD alfeizar tag');
    if (lintelInputs.length !== expectedLintelCount) {
      throw new Error(`Lintel coverage mismatch: AutoCAD requires ${expectedLintelCount} analytical lintels, but ${lintelInputs.length} were created.`);
    }
    return {
      input: {
        id: options.id,
        ...(options.baseElevation !== undefined ? { baseElevation: options.baseElevation } : {}),
        walls: wallInputs,
        lintels: lintelInputs,
        ...(sillInputs.length ? { sills: sillInputs } : {}),
        ...(options.stairs?.length ? { stairs: stairInputs(options.stairs, resolvedWalls, lintelIdsByHandle, options.lintelMaterial) } : {}),
        ...(hasFrames ? { frames: frameInputs(frameColumns, beams, braces, resolvedWalls, tags, options, contactTolerance, warnings) } : {}),
        ...(options.slabThickness !== undefined ? { slabThickness: options.slabThickness } : {}),
        levels: options.levels,
        loadCases: options.loadCases,
        ...(options.solera ? { solera: options.solera } : {}),
        ...(options.geometryTolerance !== undefined ? { geometryTolerance: options.geometryTolerance } : {}),
        ...(options.rigidArmTapTolerance !== undefined ? { rigidArmTapTolerance: options.rigidArmTapTolerance } : {}),
        ...(options.outOfPlaneStiffnessRatio !== undefined ? { outOfPlaneStiffnessRatio: options.outOfPlaneStiffnessRatio } : {}),
      },
      warnings,
      sectionResults: { x: groups.x.sections, y: groups.y.sections },
      // Each confinement column as drawn, of the lintels' concrete, with the storeys it stands in.
      columns: columns.map((geometry) => {
        const levels = options.levels.filter((level) => standsOn(geometry.handle, level.id)).map((level) => level.id);
        return { id: tags[geometry.handle]?.trim() || geometry.handle, outline: toRing(geometry), material: options.lintelMaterial, ...(levels.length < options.levels.length ? { levels } : {}) };
      }),
      coverage: {
        sourceWallCount: wallsX.length + wallsY.length,
        sourceLintelCount: lintels.length,
        analyticalWallCount: wallInputs.length,
        analyticalLintelCount: lintelInputs.length,
        ...(sills.length ? { sourceSillCount: sills.length, analyticalSillCount: sillInputs.length } : {}),
      },
    };
  }
}


/**
 * Frame members of the drawing as the model takes them: each with its section and material; a beam's or a brace's
 * end at a column taken to the column's point, a beam's end on a wall to that wall (by its id), at the end drawn.
 */
/** The stairs on the model: each support, by its handle, the wall or the lintel (its ids, a storey each) it is; or the ground. */
function stairInputs(stairs: readonly SourceStairInput[], walls: readonly { id: string; reference: RawGeometry }[], lintels: ReadonlyMap<string, readonly string[]>, material: ElasticMaterial): SpatialStairInput[] {
  const byHandle = new Map(walls.map((wall) => [wall.reference.handle, wall.id]));
  return stairs.map((stair) => ({ id: stair.id, levels: stair.levels, width: stair.width, waist: stair.waist, material,
    strips: stair.strips.map((strip) => {
      const support = (end: SourceStairSupport): SpatialStairSupportInput => {
        if ('ground' in end) return { ground: true };
        const wallId = byHandle.get(end.handle), lintelIds = lintels.get(end.handle);
        if (wallId) return { wallId };
        if (lintelIds?.length) return { lintelIds };
        throw new Error(`Escalera ${stair.id}: su apoyo ${end.handle} no es un muro ni un dintel del modelo; sobre vigas o la losa entra solo como carga.`);
      };
      return { points: strip.points, start: support(strip.start), end: support(strip.end) };
    }) }));
}

function frameInputs(frameColumns: readonly RawGeometry[], beams: readonly RawGeometry[], braces: readonly RawGeometry[], walls: readonly { id: string; reference: RawGeometry }[],
  tags: Readonly<Record<string, string | null>>, options: AutoCadSpatialModelSourceInput, tolerance: number, warnings: string[]): SpatialFrameInput[] {
  const member = (geometry: RawGeometry, category: FrameCategory) => {
    const own = options.frameMembers?.[geometry.handle], id = structuralId(geometry, tags, category, warnings);
    return { id, own, shape: frameMember(category, id, toRing(geometry), own?.section), levels: options.objectLevels?.[geometry.handle] };
  };
  const columns = frameColumns.map((geometry) => ({ ring: toRing(geometry), ...member(geometry, 'frame-column') }));
  const near = (ring: Ring, point: { x: number; y: number }) => distanceToRing(ring, point) <= tolerance;
  const atColumn = (point: { x: number; y: number }) => columns.find((column) => near(column.ring, point))?.shape.start;
  const atWall = (point: { x: number; y: number }) => walls.find((wall) => near(toRing(wall.reference), point));
  const material = (own: { material?: ElasticMaterial } | undefined) => own?.material ?? options.lintelMaterial;
  const result: SpatialFrameInput[] = columns.map(({ id, own, shape, levels }) => ({ id, role: 'column', start: shape.start, ...(shape.angle === undefined ? {} : { angle: shape.angle }), section: shape.section, material: material(own), ...(levels ? { levels } : {}) }));
  for (const [geometries, role] of [[beams, 'beam'], [braces, 'brace']] as const) for (const geometry of geometries) {
    const { id, own, shape, levels } = member(geometry, role);
    const end = (point: { x: number; y: number }) => {
      const column = atColumn(point);
      if (column) return { point: column };
      const wall = role === 'beam' ? atWall(point) : undefined;
      return wall ? { point, wallId: wall.id } : { point };
    };
    const a = end(shape.start), b = end(shape.end!);
    result.push({ id, role, start: a.point, end: b.point, ...(a.wallId ? { startWallId: a.wallId } : {}), ...(b.wallId ? { endWallId: b.wallId } : {}), section: shape.section, material: material(own), ...(levels ? { levels } : {}) });
  }
  assertUniqueIds(result.map((item) => item.id), 'Pórtico');
  return result;
}

function distanceToRing(ring: Ring, point: { x: number; y: number }): number {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  if (inside) return 0;
  return Math.min(...ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  }));
}

/** Existing APP-ALBA effective transverse-wall contribution criterion. */
export function defaultTransverseLengthLimiter(thickness: number, availableLength: number): number {
  return Math.min(availableLength / 2, Math.max(6 * thickness, availableLength / 4));
}

function resolveWalls(
  main: RawGeometry[],
  transverse: RawGeometry[],
  columns: RawGeometry[],
  direction: AnalysisDirection,
  tags: Readonly<Record<string, string | null>>,
  limiter: TransverseLengthLimiter,
  tolerance: number,
  warnings: string[],
  options: AutoCadSpatialModelSourceInput,
): { walls: ResolvedWall[]; sections: WallFusionResult[] } {
  const placement = options.sectionPlacement ?? 'adjacent';
  /*
   * Walls of one material are fused together, their columns transformed by Ec/E of that material (1 in a concrete
   * placa). A wall takes flanges of its own kind only: masonry with masonry by the project's formula, placas with
   * placas by E.060 21.9.6.3, whose webs are also what a flange of theirs stops at. Two concretes differ by their E.
   * With a single material this is one group with no ratio: the call it always was.
   */
  const groups = materialGroups([...main, ...transverse], options);
  const ratio = groups.length > 1 ? (flange: RawGeometry, wall: RawGeometry) => wallMaterialOf(flange, options).elasticModulus / wallMaterialOf(wall, options).elasticModulus : undefined;
  const results = groups.flatMap(({ material, walls }) => {
    const own = new Set(walls.map((wall) => wall.handle));
    const groupMain = main.filter((wall) => own.has(wall.handle));
    if (!groupMain.length) return [];
    const placas = isPlaca(groupMain[0]!, options);
    const flanges = transverse.filter((wall) => isPlaca(wall, options) === placas);
    const flangeLimit = placas ? placaFlangeLimiter(options) : limiter;
    const others = placas ? main : main.filter((wall) => !own.has(wall.handle));
    return columns.length > 0 || placement === 'centered' || ratio
      ? WallFusionService.fuseAllWithEndSections(
        groupMain, flanges, [...columns, ...others], new Set(columns.map((column) => column.handle)),
        flangeLimit, { transformationFactor: options.lintelMaterial.elasticModulus / material.elasticModulus, placement }, tolerance, 0.02, options.captureTransformationTrace ?? false, ratio,
      )
      : WallFusionService.fuseAll(groupMain, flanges, flangeLimit, tolerance, others, options.captureTransformationTrace ?? false);
  }).sort((a, b) => main.indexOf(a.reference) - main.indexOf(b.reference));
  const walls = results.map((result) => {
    if (result.polygons.length === 0) throw new Error(`Wall ${result.reference.handle} produced no transformed section polygon.`);
    const sectionPolygon = connectedWallComponent(result.reference, result.polygons);
    if (result.polygons.length > 1) {
      warnings.push(`Wall ${result.reference.handle} produced ${result.polygons.length} disconnected transformed components; ${result.polygons.length - 1} component(s) not connected to the physical wall were excluded.`);
    }
    return {
      id: structuralId(result.reference, tags, 'wall', warnings),
      direction,
      reference: result.reference,
      sectionPolygon,
    };
  });
  return { walls, sections: results };
}

/** The elastic material of a wall: its own, or the walls'. */
const isPlaca = (wall: RawGeometry, options: AutoCadSpatialModelSourceInput) => options.wallMaterials?.[wall.handle] !== undefined;

/** The height of a wall, from the storey below its first to its last. */
function wallTotalHeight(handle: string | undefined, options: AutoCadSpatialModelSourceInput): number {
  const levels = [...options.levels].sort((a, b) => a.elevation - b.elevation), only = handle === undefined ? undefined : options.objectLevels?.[handle];
  const standing = only ? levels.filter((level) => only.includes(level.id)) : levels, first = levels.indexOf(standing[0]!);
  return standing.at(-1)!.elevation - (first > 0 ? levels[first - 1]!.elevation : options.baseElevation ?? 0);
}

function placaFlangeLimiter(options: AutoCadSpatialModelSourceInput): TransverseLengthLimiter {
  return (_thickness, availableLength, context) => effectiveWallFlangeLength({ availableLength, reachesAdjacentWeb: context?.reachesDelimiter === true, wallHeight: wallTotalHeight(context?.longitudinalHandle, options) });
}

function wallMaterialOf(wall: RawGeometry, options: AutoCadSpatialModelSourceInput): ElasticMaterial {
  return options.wallMaterials?.[wall.handle] ?? options.wallMaterial;
}

/** Walls by material, the walls' own first; one group when every wall is of the walls' material. */
function materialGroups(walls: readonly RawGeometry[], options: AutoCadSpatialModelSourceInput): { material: ElasticMaterial; walls: RawGeometry[] }[] {
  const key = (material: ElasticMaterial) => JSON.stringify(material);
  const groups = new Map<string, { material: ElasticMaterial; walls: RawGeometry[] }>([[key(options.wallMaterial), { material: options.wallMaterial, walls: [] }]]);
  for (const wall of walls) {
    const material = wallMaterialOf(wall, options), group = groups.get(key(material));
    if (group) group.walls.push(wall); else groups.set(key(material), { material, walls: [wall] });
  }
  return [...groups.values()].filter((group) => group.walls.length);
}

function connectedWallComponent(reference: RawGeometry, polygons: readonly Ring[]): Ring {
  const physical = toRing(reference);
  const ranked = polygons.map((polygon) => ({
    polygon,
    overlap: PolygonOps.intersection(physical, polygon).reduce((sum, ring) => sum + ringArea(ring), 0),
  })).sort((a, b) => b.overlap - a.overlap);
  const selected = ranked[0];
  if (!selected || !(selected.overlap > 0)) {
    throw new Error(`Wall ${reference.handle} has no transformed component connected to its physical polygon.`);
  }
  return selected.polygon;
}

function structuralId(geometry: RawGeometry, tags: Readonly<Record<string, string | null>>, kind: string, warnings: string[]): string {
  const tag = tags[geometry.handle]?.trim();
  if (tag) return tag;
  warnings.push(`${kind} ${geometry.handle} has no AutoCAD tag; its handle is used as structural id.`);
  return geometry.handle;
}

async function readTags(query: CadGeometry, geometry: readonly RawGeometry[]): Promise<Record<string, string | null>> {
  const handles = [...new Set(geometry.map((item) => item.handle))];
  try { return handles.length > 0 ? await query.getTagsByHandles(handles) : {}; }
  catch { return {}; }
}

function directionOf(geometry: RawGeometry): AnalysisDirection {
  const angle = mainAxisAngle(toRing(geometry));
  return Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle)) ? 'x' : 'y';
}

function assertUniqueWallTags(walls: readonly ResolvedWall[]): void {
  const found = new Map<string, string>();
  for (const wall of walls) {
    const previous = found.get(wall.id);
    if (previous) throw new Error(`AutoCAD wall tag ${wall.id} is not unique: handles ${previous} and ${wall.reference.handle}. Select one plan with planBounds or correct its tags.`);
    found.set(wall.id, wall.reference.handle);
  }
}

function assertUniqueIds(ids: readonly string[], kind: string): void {
  const found = new Set<string>();
  for (const id of ids) {
    if (found.has(id)) throw new Error(`${kind} ${id} is not unique.`);
    found.add(id);
  }
}

function validateOptions(options: AutoCadSpatialModelSourceInput): void {
  for (const [name, material] of [['wall', options.wallMaterial], ['lintel', options.lintelMaterial], ...Object.entries(options.wallMaterials ?? {}).map(([handle, item]) => [`wall ${handle}`, item] as const)] as const) {
    if (!(material.elasticModulus > 0 && material.shearModulus > 0)) throw new RangeError(`${name} material requires positive E and G.`);
  }
}

/** Reject drawing primitives before any polygon/fusion calculation; never discard structural input silently. */
function assertSectionContours(groups: readonly { role: string; source: GeometrySelector | undefined; geometries: readonly RawGeometry[] }[]): void {
  const invalid: string[] = [];
  for (const group of groups) for (const geometry of group.geometries) {
    const points = toRing(geometry);
    const finite = points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y));
    const distinct = new Set(points.map(point => `${point.x},${point.y}`)).size;
    if (!geometry.closed || !finite || distinct < 3) {
      invalid.push(`${group.role} [${group.source?.describe() ?? ''}]: handle ${geometry.handle}, tipo ${geometry.type}, ${points.length} puntos; ${!geometry.closed ? 'contorno abierto' : !finite ? 'coordenadas invalidas' : 'menos de 3 vertices distintos'}.`);
    }
  }
  if (invalid.length) throw new Error(`Geometria de seccion invalida en AutoCAD:\n${invalid.join('\n')}\nDibuja cada seccion como una polilinea cerrada con al menos 3 vertices distintos. Mueve las lineas auxiliares a otra capa; no se omiten entidades automaticamente.`);
}

