import type { RawGeometry } from '../contracts/GeometrySource.js';

/** The drawing's layers and tags held by a project, so it can be worked on without CAD open. */
export interface ProjectGeometry {
    importedAt: string;
    /** Fixed XY reference in source drawing coordinates; stored points already use this local origin. */
    localOrigin?: Readonly<{ x: number; y: number }>;
    layers: Readonly<Record<string, readonly RawGeometry[]>>;
    tags: Readonly<Record<string, string | null>>;
}

/**
 * Which objects a project has, supplied by whoever uses this model. A role says where objects are
 * read from; a category groups the roles whose objects are the same type of thing.
 */
export interface RoleLayers {
    role: string;
    category: string;
    layers: readonly string[];
}
export type ObjectLayers = readonly RoleLayers[];

/** Change to one object, kept apart from the import. Dimensions and displacement are in metres. */
export interface ObjectEdit {
    /** Edited local contour, in the same model coordinates as other plan edits. */
    points?: readonly {x:number;y:number}[];
    category: string;
    /** Identifies the object within its category across new imports; see objectEntries. */
    key: string;
    /** Name the object goes by in the project. */
    name?: string;
    length?: number;
    thickness?: number;
    /** Displacement of the object from its original position. */
    moveX?: number;
    moveY?: number;
    excluded?: boolean;
}

/** Object drawn in the application; a new import never touches it. Points are in metres. */
export interface CreatedObject {
    /** Optional drawing-layer assignment; independent of the analytical role. */
    layer?:string;
    handle: string;
    role: string;
    name: string;
    closed?: boolean;
    points: readonly { x: number; y: number }[];
}

/** Everything done to the plan in the application, over an import that stays intact. */
export interface PlanEdits {
    edits: readonly ObjectEdit[];
    created: readonly CreatedObject[];
}

export const NO_PLAN_EDITS: PlanEdits = { edits: [], created: [] };

export interface ObjectEntry {
    item: RawGeometry;
    role: string;
    category: string;
    key: string;
}

export interface RectangleMeasure {
    length: number;
    thickness: number;
    center: { x: number; y: number };
    axis: { x: number; y: number };
    normal: { x: number; y: number };
}

export interface GeometryChanges {
    added: readonly string[];
    removed: readonly string[];
    changed: readonly string[];
}

type Point = { x: number; y: number };

const RELATIVE_TOLERANCE = 1e-6;

/** Corners of a ring without its closing point, repeated vertices and collinear vertices. */
function corners(points: readonly Point[]): Point[] {
    const size = Math.max(1, ...points.flatMap((point) => [Math.abs(point.x), Math.abs(point.y)]));
    const tolerance = size * 1e-9;
    const unique = points.filter((point, index) => {
        const next = points[(index + 1) % points.length]!;
        return Math.hypot(next.x - point.x, next.y - point.y) > tolerance;
    });
    return unique.filter((point, index) => {
        const previous = unique[(index + unique.length - 1) % unique.length]!;
        const next = unique[(index + 1) % unique.length]!;
        const cross = (point.x - previous.x) * (next.y - point.y) - (point.y - previous.y) * (next.x - point.x);
        return Math.abs(cross) > RELATIVE_TOLERANCE * Math.hypot(point.x - previous.x, point.y - previous.y) * Math.hypot(next.x - point.x, next.y - point.y);
    });
}

/**
 * Length, thickness and axes of a rectangle; undefined for any other shape. The length is the
 * longer side unless the axis to measure along is given.
 */
export function measureRectangle(geometry: Pick<RawGeometry, 'points'>, along?: { x: number; y: number }): RectangleMeasure | undefined {
    const measure = longerSide(geometry);
    if (!measure || !along) return measure;
    const across = Math.abs(measure.axis.x * along.x + measure.axis.y * along.y) < 0.5;
    return {
        center: measure.center,
        axis: along,
        normal: { x: -along.y, y: along.x },
        length: across ? measure.thickness : measure.length,
        thickness: across ? measure.length : measure.thickness,
    };
}

function longerSide(geometry: Pick<RawGeometry, 'points'>): RectangleMeasure | undefined {
    const ring = corners(geometry.points);
    if (ring.length !== 4) return undefined;
    const [a, b, c, d] = ring as [Point, Point, Point, Point];
    const first = { x: b.x - a.x, y: b.y - a.y };
    const second = { x: c.x - b.x, y: c.y - b.y };
    const firstLength = Math.hypot(first.x, first.y);
    const secondLength = Math.hypot(second.x, second.y);
    const dot = (first.x * second.x + first.y * second.y) / (firstLength * secondLength);
    const closes = Math.hypot(a.x + second.x - d.x, a.y + second.y - d.y) <= RELATIVE_TOLERANCE * Math.max(firstLength, secondLength);
    if (Math.abs(dot) > RELATIVE_TOLERANCE || !closes) return undefined;
    const [along, length, thickness] = firstLength >= secondLength ? [first, firstLength, secondLength] as const : [second, secondLength, firstLength] as const;
    // A fixed sense for the axis gives 'start' and 'end' the same meaning on every object.
    const sign = along.x > RELATIVE_TOLERANCE * length || (Math.abs(along.x) <= RELATIVE_TOLERANCE * length && along.y > 0) ? 1 : -1;
    const axis = { x: sign * along.x / length, y: sign * along.y / length };
    return {
        length,
        thickness,
        center: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 },
        axis,
        normal: { x: -axis.y, y: axis.x },
    };
}

const tagOf = (geometry: ProjectGeometry, item: RawGeometry) => geometry.tags[item.handle]?.trim() || item.handle;

/** The tag where it names one object only; a tag shared by several says nothing of which. */
function uniqueKeys(geometry: ProjectGeometry, items: readonly RawGeometry[]): Map<string, string> {
    const uses = new Map<string, number>();
    for (const item of items) {
        const tag = tagOf(geometry, item).toUpperCase();
        uses.set(tag, (uses.get(tag) ?? 0) + 1);
    }
    return new Map(items.map((item) => [item.handle, uses.get(tagOf(geometry, item).toUpperCase())! > 1 ? item.handle : tagOf(geometry, item)]));
}

/** The objects of the plan, each with the role and key that identify it. */
export function objectEntries(geometry: ProjectGeometry, layers: ObjectLayers): ObjectEntry[] {
    const located = layers.flatMap(({ role, category, layers: names }) => names.flatMap((name) => (geometry.layers[name] ?? []).map((item) => ({ item, role, category }))));
    const keys = new Map([...new Set(located.map((entry) => entry.category))].flatMap((category) => [...uniqueKeys(geometry, located.filter((entry) => entry.category === category).map((entry) => entry.item))]));
    const known=new Set(located.map(e=>e.item.handle));
    return [...located.map((entry) => ({ ...entry, key: keys.get(entry.item.handle)! })),...Object.values(geometry.layers).flat().filter(item=>!known.has(item.handle)).map(item=>({item,role:'reference',category:'reference',key:item.handle}))];
}

export const sameObject = (a: Pick<ObjectEdit, 'category' | 'key'>, b: Pick<ObjectEdit, 'category' | 'key'>) => a.category === b.category && a.key.trim().toUpperCase() === b.key.trim().toUpperCase();

/**
 * The edit of each object, found in one pass: the same as `edits.find(sameObject)` (the first that matches), without
 * searching the list once per object.
 */
export function editLookup(edits: readonly ObjectEdit[]): (object: Pick<ObjectEdit, 'category' | 'key'>) => ObjectEdit | undefined {
    const index = new Map<string, ObjectEdit>();
    const keyOf = (o: Pick<ObjectEdit, 'category' | 'key'>) => `${o.category}\u0000${o.key.trim().toUpperCase()}`;
    for (const edit of edits) { const key = keyOf(edit); if (!index.has(key)) index.set(key, edit); }
    return (object) => index.get(keyOf(object));
}

/** The import plus the objects drawn in the application, before any edit. */
export function withCreatedObjects(geometry: ProjectGeometry, created: readonly CreatedObject[], layers: ObjectLayers, unitsPerMeter: number): ProjectGeometry {
    if (!created.length) return geometry;
    const added: Record<string, RawGeometry[]> = {};
    const tags: Record<string, string | null> = { ...geometry.tags };
    for (const object of created) {
        const points = object.points.map((point) => ({ x: point.x * unitsPerMeter, y: point.y * unitsPerMeter, z: 0 }));
        const next = points.map((_, index) => points[(index + 1) % points.length]!);
        const area = Math.abs(points.reduce((sum, point, index) => sum + point.x * next[index]!.y - next[index]!.x * point.y, 0)) / 2;
        const length = points.reduce((sum, point, index) => sum + Math.hypot(next[index]!.x - point.x, next[index]!.y - point.y), 0);
        (added[layers.find((entry) => entry.role === object.role)?.layers[0] ?? object.role] ??= []).push({ handle: object.handle, type: 'Polyline', closed: object.closed??true, points, area:(object.closed??true)?area:0, length:(object.closed??true)?length:length-Math.hypot(points[0]!.x-points.at(-1)!.x,points[0]!.y-points.at(-1)!.y) });
        tags[object.handle] = object.name;
    }
    const names = new Set([...Object.keys(geometry.layers), ...Object.keys(added)]);
    return { ...geometry, tags, layers: Object.fromEntries([...names].map((name) => [name, [...(geometry.layers[name] ?? []), ...(added[name] ?? [])]])) };
}

const resizes = (edit: ObjectEdit) => edit.length !== undefined || edit.thickness !== undefined;

/** Its dimensions apply only to a rectangle and only when they make sense. */
function resizable(item: RawGeometry, edit: ObjectEdit): boolean {
    return !!measureRectangle(item) && (edit.length === undefined || edit.length > 0) && (edit.thickness === undefined || edit.thickness > 0);
}

function editedObject(item: RawGeometry, edit: ObjectEdit, unitsPerMeter: number): RawGeometry {
    if(edit.points){const {points:_,...rest}=edit;const points=edit.points.map(p=>({...p,x:p.x*unitsPerMeter,y:p.y*unitsPerMeter,z:0}));const perimeter=points.reduce((s,p,i)=>i+1<points.length||item.closed?s+Math.hypot(points[(i+1)%points.length]!.x-p.x,points[(i+1)%points.length]!.y-p.y):s,0);const area=item.closed?Math.abs(points.reduce((s,p,i)=>{const q=points[(i+1)%points.length]!;return s+p.x*q.y-q.x*p.y;},0))/2:0;return editedObject({...item,points,area,length:perimeter},rest,unitsPerMeter);}
    const dx = (edit.moveX ?? 0) * unitsPerMeter;
    const dy = (edit.moveY ?? 0) * unitsPerMeter;
    if (!resizes(edit) || !resizable(item, edit)) {
        return { ...item, points: item.points.map((point) => ({ ...point, x: point.x + dx, y: point.y + dy })) };
    }
    const measure = measureRectangle(item)!;
    const length = edit.length === undefined ? measure.length : edit.length * unitsPerMeter;
    const thickness = edit.thickness === undefined ? measure.thickness : edit.thickness * unitsPerMeter;
    const { axis, normal, center } = measure;
    const point = (along: number, across: number) => ({
        x: center.x + dx + axis.x * along * length / 2 + normal.x * across * thickness / 2,
        y: center.y + dy + axis.y * along * length / 2 + normal.y * across * thickness / 2,
        z: item.points[0]?.z ?? 0,
    });
    return { ...item, points: [point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)], closed: true, area: length * thickness, length: 2 * (length + thickness) };
}

/**
 * The geometry the calculations use: the import, the objects drawn in the application and the
 * edits. The import itself is untouched, so an edit can be reverted and survives a new import.
 */
export function applyPlanEdits(geometry: ProjectGeometry, { edits, created }: PlanEdits, layers: ObjectLayers, unitsPerMeter: number): ProjectGeometry {
    const base = withCreatedObjects(geometry, created, layers, unitsPerMeter);
    const tags: Record<string, string | null> = { ...base.tags };
    const editOf = new Map<string, ObjectEdit>();
    const find = editLookup(edits);
    for (const entry of objectEntries(base, layers)) {
        const edit = find(entry);
        if (!edit) continue;
        editOf.set(entry.item.handle, edit);
        if (edit.name !== undefined) tags[entry.item.handle] = edit.name;
    }
    const entries = Object.entries(base.layers).map(([name, items]) => [name, items.flatMap((item) => {
        const edit = editOf.get(item.handle);
        if (!edit) return [item];
        return edit.excluded ? [] : [editedObject(item, edit, unitsPerMeter)];
    })]);
    return { ...base, layers: Object.fromEntries(entries), tags };
}

/** Edits whose dimensions cannot apply, as when a new import made the object non-rectangular. */
export function ignoredDimensions(geometry: ProjectGeometry, { edits, created }: PlanEdits, layers: ObjectLayers, unitsPerMeter: number): ObjectEdit[] {
    return objectEntries(withCreatedObjects(geometry, created, layers, unitsPerMeter), layers).flatMap((entry) => {
        const edit = edits.find((candidate) => sameObject(candidate, entry));
        return edit && resizes(edit) && !edit.excluded && !resizable(entry.item, edit) ? [edit] : [];
    });
}

/** Edits of objects that no longer exist in a new import. */
export function orphanEdits({ edits, created }: PlanEdits, geometry: ProjectGeometry, layers: ObjectLayers, unitsPerMeter: number): ObjectEdit[] {
    const entries = objectEntries(withCreatedObjects(geometry, created, layers, unitsPerMeter), layers);
    return edits.filter((edit) => !entries.some((entry) => sameObject(edit, entry)));
}

const fingerprint = (item: RawGeometry) => item.points.map((point) => `${point.x.toFixed(6)},${point.y.toFixed(6)}`).join(';');

/** What differs between two imports, by tag, for the engineer to accept before applying it. */
export function diffGeometry(previous: ProjectGeometry, next: ProjectGeometry): GeometryChanges {
    const index = (geometry: ProjectGeometry) => {
        const items = Object.values(geometry.layers).flat();
        const keys = uniqueKeys(geometry, items);
        return new Map(items.map((item) => [keys.get(item.handle)!, fingerprint(item)]));
    };
    const before = index(previous);
    const after = index(next);
    return {
        added: [...after.keys()].filter((key) => !before.has(key)),
        removed: [...before.keys()].filter((key) => !after.has(key)),
        changed: [...after].filter(([key, value]) => before.has(key) && before.get(key) !== value).map(([key]) => key),
    };
}

function segments(item: RawGeometry): [Point, Point][] {
    return item.points.map((point, index) => [point, item.points[(index + 1) % item.points.length]!]);
}

function segmentDistance([a, b]: [Point, Point], [c, d]: [Point, Point]): number {
    const toSegment = (p: Point, q: Point, r: Point) => {
        const dx = r.x - q.x;
        const dy = r.y - q.y;
        const span = dx * dx + dy * dy;
        const t = span === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / span));
        return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy);
    };
    const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
    return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

function touches(first: RawGeometry, second: RawGeometry, tolerance: number): boolean {
    return segments(first).some((a) => segments(second).some((b) => segmentDistance(a, b) <= tolerance));
}

function covers(item: RawGeometry, point: Point, tolerance: number): boolean {
    if (segments(item).some((edge) => segmentDistance(edge, [point, point]) <= tolerance)) return true;
    let inside = false;
    for (const [a, b] of segments(item)) if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    return inside;
}

const GAP_SAMPLES = 10;

/** Whether what stands between two separate elements fills the whole way from one to the other. */
function bridged(first: RawGeometry, second: RawGeometry, carriers: readonly RawGeometry[], tolerance: number): boolean {
    const extent = (item: RawGeometry, axis: 'x' | 'y') => { const values = item.points.map((point) => point[axis]); return [Math.min(...values), Math.max(...values)] as const; };
    const way = (axis: 'x' | 'y') => {
        const [a0, a1] = extent(first, axis), [b0, b1] = extent(second, axis);
        if (a1 < b0) return [a1, b0] as const;
        if (b1 < a0) return [a0, b1] as const;
        const middle = (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
        return [middle, middle] as const;
    };
    const [x0, x1] = way('x'), [y0, y1] = way('y');
    if (x0 === x1 && y0 === y1) return false;
    const others = carriers.filter((item) => item !== first && item !== second);
    return Array.from({ length: GAP_SAMPLES - 1 }, (_, index) => (index + 1) / GAP_SAMPLES)
        .every((t) => others.some((item) => covers(item, { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t }, tolerance)));
}

/**
 * Elements an edit disconnected: they touched in the import and no longer touch, with nothing of the `carriers`
 * layers filling the way between them. A wall cut by a placa and continued beyond it has lost no connection; one
 * moved off what it stood against has, however connected the rest of the building is.
 */
export function lostContacts(imported: ProjectGeometry, effective: ProjectGeometry, tolerance: number, carrierLayers: readonly string[] = []): readonly [string, string][] {
    const items = (geometry: ProjectGeometry) => new Map(Object.values(geometry.layers).flat().map((item) => [item.handle, item]));
    const before = items(imported);
    const after = items(effective);
    // An object drawn after the import had no contacts to lose.
    const moved = [...after].filter(([handle, item]) => before.has(handle) && before.get(handle) !== item).map(([handle]) => handle);
    const pairs: [string, string][] = [];
    const seen = new Set<string>();
    const carriers = carrierLayers.flatMap((name) => effective.layers[name] ?? []);
    for (const handle of moved) {
        for (const [other, item] of after) {
            const pair = [handle, other].sort().join('|');
            if (other === handle || seen.has(pair) || !before.has(other)) continue;
            seen.add(pair);
            if (touches(before.get(handle)!, before.get(other)!, tolerance) && !touches(after.get(handle)!, item, tolerance) && !bridged(after.get(handle)!, item, carriers, tolerance)) {
                pairs.push([tagOf(effective, after.get(handle)!), tagOf(effective, item)]);
            }
        }
    }
    return pairs;
}
