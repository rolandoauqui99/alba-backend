import { Layer, type LayerReference } from '@app-alba/layers';
import type { GeometryQuery, RawGeometry, GeometrySelector } from './GeometrySource.js';
export type { GeometrySelector } from './GeometrySource.js';

export class ByLayer implements GeometrySelector {
    constructor(private readonly layer: LayerReference) { }

    resolve(client: GeometryQuery): Promise<RawGeometry[]> {
        return client.getGeometryByLayer(Layer.name(this.layer));
    }

    async resolveLabels(client: GeometryQuery): Promise<Map<string, string>> {
        const geometries = await this.resolve(client);
        return new Map(geometries.map((g) => [g.handle, Layer.name(this.layer)]));
    }

    describe(): string {
        return `layer:${Layer.name(this.layer)}`;
    }
}

export class ByTag implements GeometrySelector {
    constructor(private readonly tag: string) { }

    resolve(client: GeometryQuery): Promise<RawGeometry[]> {
        return client.getGeometryByTag(this.tag);
    }

    async resolveLabels(client: GeometryQuery): Promise<Map<string, string>> {
        const geometries = await this.resolve(client);
        return new Map(geometries.map((g) => [g.handle, this.tag]));
    }

    describe(): string {
        return `tag:${this.tag}`;
    }
}

export class CombinedSelector implements GeometrySelector {
    constructor(private readonly selectors: GeometrySelector[]) { }

    async resolve(client: GeometryQuery): Promise<RawGeometry[]> {
        const groups = await Promise.all(this.selectors.map((s) => s.resolve(client)));
        const seen = new Set<string>();
        const merged: RawGeometry[] = [];
        for (const group of groups) {
            for (const geometry of group) {
                if (seen.has(geometry.handle)) continue;
                seen.add(geometry.handle);
                merged.push(geometry);
            }
        }
        return merged;
    }

    async resolveLabels(client: GeometryQuery): Promise<Map<string, string>> {
        const maps = await Promise.all(this.selectors.map((s) => s.resolveLabels(client)));
        const combined = new Map<string, string>();
        for (const m of maps) {
            for (const [handle, label] of m) {
                if (!combined.has(handle)) combined.set(handle, label);
            }
        }
        return combined;
    }

    describe(): string {
        return `combined(${this.selectors.map((s) => s.describe()).join(', ')})`;
    }
}

export function byTags(...tags: string[]): GeometrySelector {
    return new CombinedSelector(tags.map((t) => new ByTag(t)));
}

export function byLayers(...layers: LayerReference[]): GeometrySelector {
    return new CombinedSelector(layers.map((l) => new ByLayer(l)));
}