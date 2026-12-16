export interface DrawingLayer {
    name: string;
    color: string;
    visible?: boolean;
    frozen?: boolean;
    locked?: boolean;
    lineType?: 'continuous' | 'dashed' | 'center';
    lineWeight?: number;
    opacity?: number;
}
export interface DrawingLayers {
    layers: readonly DrawingLayer[];
    assignments: Readonly<Record<string, string>>;
    current: string;
    aliases?: Readonly<Record<string, string>>;
}
const validName = (name: string) => !!name.trim() && name === name.trim() && !/[\u0000-\u001f]/.test(name);
/** Layer operations are atomic and know nothing about CAD, geometry roles or React. */
export class LayerCatalog {
    constructor(readonly state: DrawingLayers) { const names = new Set<string>(); for (const l of state.layers) {
        if (!validName(l.name) || names.has(l.name.toLowerCase()) || !/^#[0-9a-f]{6}$/i.test(l.color) || l.opacity !== undefined && (!Number.isFinite(l.opacity) || l.opacity < 0 || l.opacity > 1) || l.lineWeight !== undefined && (!Number.isFinite(l.lineWeight) || l.lineWeight <= 0) || l.lineType !== undefined && !['continuous', 'dashed', 'center'].includes(l.lineType))
            throw new Error('Propiedades de capa inválidas.');
        names.add(l.name.toLowerCase());
    } const has = (name: string) => state.layers.some(l => l.name === name); if (!has(state.current) || Object.values(state.assignments).some(n => !has(n)) || Object.values(state.aliases ?? {}).some(n => !has(n)))
        throw new Error('Capa desconocida.'); }
    private require(name: string) { if (!this.state.layers.some(l => l.name === name))
        throw new Error('Capa desconocida: ' + name); }
    private checked(state: DrawingLayers) { return new LayerCatalog(state).state; }
    patch(name: string, patch: Partial<Omit<DrawingLayer, 'name'>>): DrawingLayers { this.require(name); if (name === this.state.current && patch.frozen)
        throw new Error('La capa actual no se puede congelar.'); return this.checked({ ...this.state, layers: this.state.layers.map(l => l.name === name ? { ...l, ...patch } : l) }); }
    update(name: string, color: string) { return this.patch(name, { color }); }
    add(name: string, color = '#657786'): DrawingLayers { if (this.state.layers.some(l => l.name.toLowerCase() === name.toLowerCase()))
        throw new Error('La capa ya existe.'); return this.checked({ ...this.state, layers: [...this.state.layers, { name, color }], current: name }); }
    setCurrent(name: string): DrawingLayers { this.require(name); const layer = this.state.layers.find(l => l.name === name)!; if (layer.frozen)
        throw new Error('Descongela la capa antes de hacerla actual.'); return this.checked({ ...this.state, current: name }); }
    assign(ids: readonly string[], name: string): DrawingLayers { this.require(name); return this.checked({ ...this.state, assignments: { ...this.state.assignments, ...Object.fromEntries(ids.map(id => [id, name])) } }); }
    rename(name: string, next: string): DrawingLayers { this.require(name); if (name === '0')
        throw new Error('La capa 0 no se puede renombrar.'); if (this.state.layers.find(l => l.name === name)?.locked)
        throw new Error('Desbloquea la capa antes de renombrarla.'); if (name === next)
        return this.state; if (this.state.layers.some(l => l.name.toLowerCase() === next.toLowerCase() && l.name !== name))
        throw new Error('La capa ya existe.'); return this.checked({ ...this.state, layers: this.state.layers.map(l => l.name === name ? { ...l, name: next } : l), current: this.state.current === name ? next : this.state.current, assignments: Object.fromEntries(Object.entries(this.state.assignments).map(([id, n]) => [id, n === name ? next : n])), aliases: { ...Object.fromEntries(Object.entries(this.state.aliases ?? {}).map(([id, n]) => [id, n === name ? next : n])), [name]: next } }); }
    remove(name: string, used = false): DrawingLayers { this.require(name); if (name === '0')
        throw new Error('La capa 0 no se puede eliminar.'); if (name === this.state.current)
        throw new Error('No se puede eliminar la capa actual.'); if (used || Object.values(this.state.assignments).includes(name))
        throw new Error('La capa contiene entidades. Transfiérelas a otra capa.'); return this.checked({ ...this.state, layers: this.state.layers.filter(l => l.name !== name), aliases: { ...Object.fromEntries(Object.entries(this.state.aliases ?? {}).map(([id, n]) => [id, n === name ? '0' : n])), [name]: '0' } }); }
    merge(name: string, target: string): DrawingLayers { this.require(name); this.require(target); if (name === '0' || name === target)
        throw new Error('Transferencia de capas inválida.'); if (this.state.layers.some(l => (l.name === name || l.name === target) && (l.locked || l.frozen)))
        throw new Error('Desbloquea y descongela las capas antes de transferir entidades.'); return this.checked({ ...this.state, layers: this.state.layers.filter(l => l.name !== name), current: this.state.current === name ? target : this.state.current, assignments: Object.fromEntries(Object.entries(this.state.assignments).map(([id, n]) => [id, n === name ? target : n])), aliases: { ...Object.fromEntries(Object.entries(this.state.aliases ?? {}).map(([id, n]) => [id, n === name ? target : n])), [name]: target } }); }
}
