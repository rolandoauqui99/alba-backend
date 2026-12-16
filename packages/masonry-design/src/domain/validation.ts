import type {
  DesignConfiguration,
  DesignInput,
  ReinforcementCatalog,
  SectionCandidate,
  ReinforcementLayout,
} from "../contracts/models.js";
export function finite(n: number, label: string): void {
  if (!Number.isFinite(n)) throw new TypeError(`${label} must be finite`);
}
export function positive(n: number, label: string): void {
  finite(n, label);
  if (n <= 0) throw new RangeError(`${label} must be positive`);
}
export function nonnegative(n: number, label: string): void {
  finite(n, label);
  if (n < 0) throw new RangeError(`${label} must be nonnegative`);
}
export function identifier(s: string, label: string): void {
  if (typeof s !== "string" || !s.trim() || s.length > 512)
    throw new TypeError(`${label}: nonempty identifier required`);
}
export function validateSection(s: SectionCandidate): void {
  identifier(s.id, "section.id");
  positive(s.width, "width");
  positive(s.depth, "depth");
  if ((s.joined?.length ?? 0) > 8) throw new RangeError("Too many joined rectangles");
  for (const p of s.joined ?? []) {
    finite(p.x, "joined x");
    finite(p.y, "joined y");
    positive(p.width, "joined width");
    positive(p.depth, "joined depth");
    // One piece: each joined rectangle overlaps the element's own.
    if (Math.abs(p.x) >= (s.width + p.width) / 2 || Math.abs(p.y) >= (s.depth + p.depth) / 2)
      throw new RangeError("A joined rectangle must overlap the section");
  }
}
export function validateInput(v: DesignInput): void {
  const d = v.demands;
  if ("units" in d) throw new TypeError("Unit metadata is not accepted by numeric v2; migrate at the input boundary.");
  if (!["cracked", "uncracked", "ordinary-lintel"].includes(d.regime))
    throw new TypeError("Unknown wall/design regime");
  for (const [name, value] of Object.entries({
    normalWeight: v.materials.concrete.normalWeight,
    transverseWall: v.context.transverseWall,
    wallBraced: v.context.wallBraced,
    deflectionSensitive: v.context.deflectionSensitive,
    ...Object.fromEntries(
      ["lapSplices", "topCast", "epoxyCoated"].map((k) => [
        k,
        v.context.anchorage[k as "lapSplices" | "topCast" | "epoxyCoated"],
      ]),
    ),
  }))
    if (typeof value !== "boolean")
      throw new TypeError("Declare " + name + " explicitly");
  for (const [value, allowed] of [
    [v.context.exposure, ["interior", "weather", "cast-against-soil", "fair-faced"]],
    [v.context.friction, ["untreated", "roughened"]],
    [
      v.context.lintelSupport,
      ["simple", "one-continuous", "both-continuous", "cantilever"],
    ],
    [v.context.lintelRole, ["secondary", "seismic-coupling"]],
  ] as const)
    if (!allowed.includes(value as never))
      throw new TypeError("Unknown design condition");
  for (const [key, value] of Object.entries({
    engine: d.origin.engine,
    modelId: d.origin.modelId,
    modelRevision: d.origin.modelRevision,
    analysisRevision: d.origin.analysisRevision,
    procedure: d.origin.procedure,
  }))
    identifier(value, key);
  if (
    !["signed-local", "wall-magnitudes", "design-actions"].includes(
      d.origin.representation,
    ) ||
    !Array.isArray(d.origin.sourceIds)
  )
    throw new TypeError("Invalid demand provenance");
  identifier(d.element.id, "element.id");
  identifier(d.element.wallId, "wallId");
  identifier(d.element.levelId, "levelId");
  if (!["column", "solera", "lintel"].includes(d.element.kind))
    throw new TypeError("Unsupported element kind");

  if (
    d.coordinateSystem !== "element-local" ||
    d.signConvention !== "compression-positive;M-positive-bottom-tension"
  )
    throw new TypeError("Unsupported coordinate/sign convention");
  positive(d.element.length, "length");
  positive(d.element.wallThickness, "wallThickness");
  positive(d.element.slabThickness, "slabThickness");
  if (!d.points.length || d.points.length > 10000)
    throw new RangeError("Provide 1–10000 concurrent action records");
  const keys = new Set<string>();
  for (const p of d.points) {
    identifier(p.caseId, "caseId");
    const key = p.caseId + "|" + p.station + "|" + (p.sourceRecordId ?? "");
    if (keys.has(key)) throw new RangeError("Duplicate case/station");
    keys.add(key);
    for (const x of ["tension", "compression", "station"] as const)
      nonnegative(p[x], x);
    if (p.station > d.element.length)
      throw new RangeError("Station lies outside element");
    for (const x of ["shear", "moment", "axial", "torsion"] as const)
      finite(p[x], x);
    if (p.gravityShear !== undefined) finite(p.gravityShear, "gravityShear");
  }
  for (const n of [
    v.materials.concrete.fc,
    v.materials.steel.fy,
    v.materials.steel.fyt,
    v.materials.steel.es,
    v.context.cover,
    v.context.aggregateSize,
    v.context.buildingHeight,
  ])
    positive(n, "material/context");
  if (
    !Number.isInteger(v.context.story) ||
    v.context.story < 1 ||
    v.context.story > v.context.totalStories
  )
    throw new RangeError("Invalid storey index");
  if (!Number.isInteger(v.context.totalStories) || v.context.totalStories < 1)
    throw new RangeError("totalStories must be a positive integer");
  nonnegative(v.context.effectiveDepth, "effectiveDepth");
  for (const n of [
    v.context.anchorage.startAvailable,
    v.context.anchorage.endAvailable,
    v.context.anchorage.startJointLength,
    v.context.anchorage.endJointLength,
    v.context.anchorage.footingEmbedment,
  ])
    nonnegative(n, "anchorage");
}
export function validateCatalog(c: ReinforcementCatalog): void {
  identifier(c.id, "catalog.id");
  identifier(c.revision, "catalog.revision");
  if (!c.bars.length || c.bars.length > 100)
    throw new RangeError("Catalog requires 1–100 bars");
  const ids = new Set<string>();
  for (const b of c.bars) {
    identifier(b.id, "bar.id");
    if (ids.has(b.id)) throw new RangeError("Duplicate catalog bar ID");
    ids.add(b.id);
    positive(b.diameter, "diameter");
    positive(b.area, "area");
    for (const flag of [b.longitudinal, b.transverse, b.available])
      if (typeof flag !== "boolean")
        throw new TypeError("Catalog availability/use must be explicit");
    finite(b.preference, "preference");
    if (
      b.effectiveDiameter !== undefined &&
      (!Number.isFinite(b.effectiveDiameter) ||
        b.effectiveDiameter < b.diameter)
    )
      throw new RangeError(
        "Effective diameter cannot be smaller than nominal diameter",
      );
  }
}
/** Manual layouts receive the same finite-value validation as generated candidates. */
export function validateLayout(l: ReinforcementLayout): void {
  if (!l.bars.length || l.bars.length > 1000)
    throw new RangeError("Invalid bar count");
  for (const b of l.bars) {
    positive(b.diameter, "bar diameter");
    positive(b.area, "bar area");
    if (
      b.effectiveDiameter !== undefined &&
      (!Number.isFinite(b.effectiveDiameter) ||
        b.effectiveDiameter < b.diameter)
    )
      throw new RangeError("Invalid physical bar diameter");
    finite(b.x, "bar x");
    finite(b.y, "bar y");
    nonnegative(b.startExtension, "extension");
    nonnegative(b.endExtension, "extension");
  }
  positive(l.stirrup.diameter, "tie diameter");
  positive(l.stirrup.area, "tie area");
  if (
    l.stirrup.effectiveDiameter !== undefined &&
    (!Number.isFinite(l.stirrup.effectiveDiameter) ||
      l.stirrup.effectiveDiameter < l.stirrup.diameter)
  )
    throw new RangeError("Invalid physical hoop diameter");
  positive(l.stirrup.hookTail, "hook tail");
  positive(l.stirrup.bendInsideDiameter, "bend diameter");
  for (const p of [l.stirrup.centerline, ...(l.stirrup.joined ?? [])].flat()) {
    finite(p.x, "tie x");
    finite(p.y, "tie y");
  }
  for (const positions of [
    l.stirrup.positions,
    l.stirrup.startJointPositions,
    l.stirrup.endJointPositions,
    l.stirrup.footingPositions,
  ]) {
    if (positions.length > 100000) throw new RangeError("Too many ties");
    for (const p of positions) finite(p, "tie position");
  }
  for (const z of l.stirrup.zones) {
    nonnegative(z.from, "zone start");
    positive(z.to, "zone end");
    positive(z.spacing, "zone spacing");
    if (z.to <= z.from) throw new RangeError("Invalid tie zone");
  }
}

/** Runtime boundary for persisted/IPC configurations. Fails before malformed data reaches UI or search. */
export function parseDesignConfiguration(value: unknown): DesignConfiguration {
  if (
    typeof value !== "object" ||
    value === null ||
    !("schema" in value) ||
    value.schema !== "masonry-design/2"
  )
    throw new TypeError("Expected masonry-design/2 configuration");
  const c = value as DesignConfiguration;
  validateInput(c);
  validateCatalog(c.catalog);
  for (const k of [
    "maxBars",
    "maxCandidates",
    "maxSections",
    "maxAlternatives",
  ] as const)
    if (
      !Number.isInteger(c.constraints[k]) ||
      c.constraints[k] < 1 ||
      c.constraints[k] > 100000
    )
      throw new RangeError("Invalid " + k);
  if (!(c.constraints.maxSteelRatio > 0 && c.constraints.maxSteelRatio < 1))
    throw new RangeError("Invalid steel ratio");
  if (
    !Array.isArray(c.constraints.faceCounts) ||
    !c.constraints.faceCounts.length ||
    c.constraints.faceCounts.length > 20 ||
    c.constraints.faceCounts.some(
      (n) => !Number.isInteger(n) || n < 2 || n > 100,
    )
  )
    throw new RangeError("Invalid face counts");
  if (
    !Array.isArray(c.constraints.spacingOptions) ||
    !c.constraints.spacingOptions.length ||
    c.constraints.spacingOptions.length > 100 ||
    c.constraints.spacingOptions.some((n) => !Number.isFinite(n) || n <= 0)
  )
    throw new RangeError("Invalid hoop spacing search");
  const allowed = [
    "steel-area",
    "bar-count",
    "section-area",
    "diameter-variety",
    "congestion",
    "catalog-preference",
    "hoop-diameter",
  ];
  if (
    !Array.isArray(c.preferences.priorities) ||
    !c.preferences.priorities.length ||
    new Set(c.preferences.priorities).size !==
      c.preferences.priorities.length ||
    c.preferences.priorities.some((p) => !allowed.includes(p))
  )
    throw new TypeError("Invalid ranking priorities");
  const s = c.constraints.sections;
  if (s.mode === "fixed") validateSection({ ...s.section, id: "input" });
  else if (s.mode === "list") {
    if (!s.sections.length || s.sections.length > 100000)
      throw new RangeError("Invalid section list");
    for (const item of s.sections) validateSection({ ...item, id: "input" });
  } else if (s.mode === "grid") {
    for (const axis of [s.width, s.depth]) {
      positive(axis.min, "dimension minimum");
      positive(axis.max, "dimension maximum");
      positive(axis.step, "dimension step");
      if (axis.max < axis.min)
        throw new RangeError("Reversed dimension interval");
    }
  } else throw new TypeError("Unknown section search mode");
  return c;
}
