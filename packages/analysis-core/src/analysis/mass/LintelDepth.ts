/** The depth of each lintel, by its handle: none is typical, each lintel has its own. */
export type LintelDepths = Readonly<Record<string, number>>;

/** The depth of a lintel, or undefined when it has no positive one. */
export function lintelDepthOf(handle: string, depths: LintelDepths | undefined): number | undefined {
    const depth = depths?.[handle];
    return depth !== undefined && depth > 0 && Number.isFinite(depth) ? depth : undefined;
}

/** The depth of a lintel; it is never invented, so a lintel without one stops the calculation naming it. */
export function requiredLintelDepth(handle: string, depths: LintelDepths | undefined, name: string = handle): number {
    const depth = lintelDepthOf(handle, depths);
    if (depth === undefined) throw new Error(`Define el peralte del dintel ${name}.`);
    return depth;
}

/** Whether every depth given is positive. */
export function lintelDepthsAreValid(depths: LintelDepths | undefined): boolean {
    return Object.values(depths ?? {}).every((value) => value > 0 && Number.isFinite(value));
}
