/**
 * The pages of a document as Typst writes it in one SVG, one under the other, each made an SVG of its own: small
 * enough for a view to draw. Read as data, tag by tag: the elements at the top of the document, then the glyphs each
 * page uses among those it defines once at the end.
 */

/** Where each element directly under the root starts and ends in the text, and what it is. */
function topElements(svg: string): { name: string; start: number; end: number }[] {
  const elements: { name: string; start: number; end: number }[] = [];
  const tag = /<(\/?)([a-zA-Z][\w:-]*)[^>]*?(\/?)>/g;
  let depth = 0, open: { name: string; start: number } | undefined;
  for (let match = tag.exec(svg); match; match = tag.exec(svg)) {
    const [whole, closing, name, selfClosing] = match as unknown as [string, string, string, string];
    if (closing) {
      depth -= 1;
      if (depth === 1 && open) { elements.push({ ...open, end: match.index + whole.length }); open = undefined; }
    } else if (selfClosing) {
      if (depth === 1) elements.push({ name, start: match.index, end: match.index + whole.length });
    } else {
      if (depth === 1) open = { name, start: match.index };
      depth += 1;
    }
  }
  return elements;
}

/** The glyphs a part of the document draws, by the names it refers to them with. */
const usedGlyphs = (part: string) => new Set(Array.from(part.matchAll(/xlink:href="#([^"]+)"/g), (match) => match[1]!));

/** Each glyph the document defines, by its name. */
function glyphs(defs: string): Map<string, string> {
  return new Map(Array.from(defs.matchAll(/<symbol id="([^"]+)"[\s\S]*?<\/symbol>/g), (match) => [match[1]!, match[0]]));
}

/** Where a page starts down the document: its group moved down by it, the first not moved. */
const offset = (group: string) => Number(/^<g\b[^>]*\stransform="matrix\(1 0 0 1 0 ([\d.]+)\)"/.exec(group)?.[1] ?? 0);

/**
 * The pages, each an SVG of its own page size with only the glyphs it draws; the page's place in the document kept by
 * its view box. A page as high as the paper is upright, one less high turned: as wide as the paper is high. Empty when
 * the text is not the document as Typst writes it.
 */
export function svgPages(svg: string, paper: { width: number; height: number }): string[] {
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0];
  const box = root && /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(root);
  if (!root || !box) return [];
  const total = Number(box[2]);
  const elements = topElements(svg), defs = elements.find((element) => element.name === 'defs');
  const defined = defs ? glyphs(svg.slice(defs.start, defs.end)) : new Map<string, string>();
  // Each page's drawing is a group; what is not a group or the glyphs is a page's own background, left out.
  const groups = elements.filter((element) => element.name === 'g').map((group) => svg.slice(group.start, group.end));
  if (!groups.length) return [];
  const tops = groups.map(offset);
  const namespaces = Array.from(root.matchAll(/\sxmlns(?::\w+)?="[^"]*"/g), (match) => match[0]).join('');
  return groups.map((drawing, page) => {
    const top = tops[page]!, height = (tops[page + 1] ?? total) - top;
    const width = Math.abs(height - paper.height) < 1 ? paper.width : paper.height;
    const own = [...usedGlyphs(drawing)].flatMap((name) => defined.get(name) ?? []).join('');
    return `<svg viewBox="0 ${top} ${width} ${height}" width="${width}pt" height="${height}pt"${namespaces}>${drawing}<defs>${own}</defs></svg>`;
  });
}
