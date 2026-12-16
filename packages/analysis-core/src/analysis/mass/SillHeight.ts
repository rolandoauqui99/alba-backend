/** The heights of the sills of a floor: each sill its own, by handle, else the typical one of the floor. */
export interface SillHeights {
    /** The typical height: what a sill with no height of its own stands to. */
    sillHeight?: number;
    /** The heights of the sills that have their own, by the handle of the sill. */
    sillHeights?: Readonly<Record<string, number>>;
}

/** The height a sill stands to, or undefined when neither it nor the floor defines a positive one. */
export function sillHeightOf(handle: string, heights: SillHeights): number | undefined {
    const height = heights.sillHeights?.[handle] ?? heights.sillHeight;
    return height !== undefined && height > 0 && Number.isFinite(height) ? height : undefined;
}

/** The height a sill stands to; it is never invented, so a sill without one stops the calculation naming it. */
export function requiredSillHeight(handle: string, heights: SillHeights, name: string = handle): number {
    const height = sillHeightOf(handle, heights);
    if (height === undefined) throw new Error(`Define la altura del alféizar ${name}.`);
    return height;
}

/** Whether every height given is positive: the typical one and each sill's own. */
export function sillHeightsAreValid(heights: SillHeights): boolean {
    const positive = (value: number) => value > 0 && Number.isFinite(value);
    return (heights.sillHeight === undefined || positive(heights.sillHeight)) && Object.values(heights.sillHeights ?? {}).every(positive);
}

/** The heights, as an options object carries them: only those defined. */
export function sillHeightFields(heights: SillHeights): SillHeights {
    return { ...(heights.sillHeight !== undefined ? { sillHeight: heights.sillHeight } : {}), ...(heights.sillHeights ? { sillHeights: heights.sillHeights } : {}) };
}
