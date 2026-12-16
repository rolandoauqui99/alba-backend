import { Layer, type LayerReference } from '@app-alba/layers';
import type { GeometryQuery, RawGeometry } from '../contracts/GeometrySource.js';
import type { ProjectGeometry } from './ProjectGeometry.js';
/** Immutable geometry input boundary. No live connection survives capture. */
export class ProjectGeometrySnapshot implements GeometryQuery {
    private constructor(private readonly layers: ReadonlyMap<string, RawGeometry[]>, private readonly tags: Readonly<Record<string, string | null>>) { }
    static async capture(query: GeometryQuery, layers: readonly LayerReference[]): Promise<ProjectGeometrySnapshot> {
        const names = [...new Set(layers.map(layer => Layer.name(layer)))];
        const entries = await Promise.all(names.map(async (name) => [name, structuredClone(await query.getGeometryByLayer(name))] as const));
        const handles = [...new Set(entries.flatMap(([, items]) => items.map(item => item.handle)))];
        return new ProjectGeometrySnapshot(new Map(entries), structuredClone(await query.getTagsByHandles(handles)));
    }
    /** Geometry stored in a project: no CAD connection is needed from here on. */
    static fromDocument(geometry: ProjectGeometry): ProjectGeometrySnapshot {
        return new ProjectGeometrySnapshot(new Map(Object.entries(geometry.layers).map(([name, items]) => [name, structuredClone([...items])])), geometry.tags);
    }
    toDocument(importedAt: string): ProjectGeometry {
        return { importedAt, layers: Object.fromEntries(this.layers), tags: this.tags };
    }
    async getGeometryByLayer(layer: LayerReference) { const name = Layer.name(layer); const items = this.layers.get(name); if (!items)
        throw new Error('La capa ' + name + ' no está en la geometría del proyecto. Importa de nuevo desde AutoCAD.'); return structuredClone(items); }
    async getGeometryByTag(tag: string) { return structuredClone([...this.layers.values()].flat().filter(g => this.tags[g.handle] === tag)); }
    async getTagsByHandles(handles: string[]) { return Object.fromEntries(handles.map(handle => [handle, this.tags[handle] ?? null])); }
}
