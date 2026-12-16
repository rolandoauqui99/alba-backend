import type {ColorInput} from '@app-alba/colors';

export type LayerColor = ColorInput | number;

/** Shared, serializable layer contract. Destinations interpret the optional color. */
export interface LayerDefinition<TColor = LayerColor> {
    readonly name: string;
    readonly color?: TColor;
}

/** Strings remain supported only for compatibility with existing callers/files. */
export type LayerReference<TColor = LayerColor> = LayerDefinition<TColor> | string;

/** Immutable reusable layer value; validation and legacy-name resolution live here. */
export class Layer<TColor = LayerColor> implements LayerDefinition<TColor> {
    readonly name: string;
    readonly color?: TColor;
    constructor(name: string, color?: NoInfer<TColor>) {
        if (typeof name !== 'string' || !name.trim()) throw new Error('La capa requiere un nombre no vacio.');
        this.name = name.trim();
        if (color !== undefined) this.color = color;
        Object.freeze(this);
    }
    static from<TColor = LayerColor>(input: LayerReference<TColor>, fallbackColor?: TColor): Layer<TColor> {
        if (typeof input === 'string') return new Layer<TColor>(input, fallbackColor);
        if (!input || typeof input !== 'object') throw new Error('Indica una capa con { name, color? }.');
        return new Layer<TColor>(input.name, input.color ?? fallbackColor);
    }
    static name<TColor>(input: LayerReference<TColor>): string { return Layer.from(input).name; }
    static color(input: LayerReference, fallback?: LayerColor): LayerColor | undefined {
        return typeof input === 'string' ? fallback : input.color ?? fallback;
    }
    toJSON(): LayerDefinition<TColor> {
        return {name:this.name,...(this.color !== undefined ? {color:this.color} : {})};
    }
}
