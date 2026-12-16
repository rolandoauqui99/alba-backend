/** Natural numeric order within X walls, then Y walls, then other tags. */
export function compareWallTags(a: string, b: string): number {
    const category = (tag: string) => /X$/i.test(tag) ? 0 : /Y$/i.test(tag) ? 1 : 2;
    return category(a) - category(b) || a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}
