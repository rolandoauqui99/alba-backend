import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Math as WordMath, MathFraction, MathRun, Packer, PageNumber, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType } from 'docx';
import sharp from 'sharp';

/** A part of an equation: a text, or a fraction of two. */
export type EquationPart = string | { numerator: string; denominator: string };
/** What a document that explains a procedure is made of, in the order it is read. A figure is an SVG with its viewBox, as wide as `width` of the page and no taller than `height` px. */
export type ProcedureBlock =
  | { kind: 'heading'; level: 1 | 2; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'equation'; parts: readonly EquationPart[] }
  | { kind: 'table'; caption: string; headers: readonly string[]; rows: readonly (readonly string[])[]; widths?: readonly number[] }
  | { kind: 'figure'; svg: string; caption: string; width?: number; height?: number };

/** An A4 page in twentieths of a point, and the width of its text in px at 96 to the inch. */
const PAGE = { width: 11906, height: 16838 }, TEXT = 640, TALLEST = 820, TWIPS = 15, SIZE = 20, SMALL = 18;
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'C8C8C8' };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: LINE, insideVertical: LINE };

/** The drawing at twice the size it has on the page, so that its lines and texts are sharp. */
async function picture(svg: string, width: number, tallest = TALLEST): Promise<{ png: Buffer; width: number; height: number }> {
  const box = /viewBox="([^"]+)"/.exec(svg)?.[1]?.split(/[\s,]+/).map(Number);
  // No taller than what a page leaves under its caption.
  const aspect = box && box[2]! > 0 && box[3]! > 0 ? box[3]! / box[2]! : 0.75;
  width = Math.round(Math.min(width, tallest / aspect));
  const height = Math.round(width * aspect);
  // Its own size, if it has one, gives way to the one it has on the page.
  const sized = svg.replace(/<svg\b[^>]*>/, (root) => root.replace(/\s(width|height)="[^"]*"/g, '').replace(/^<svg\b/, `<svg width="${2 * width}" height="${2 * height}"`));
  return { png: await sharp(Buffer.from(sized)).png().toBuffer(), width, height };
}

const caption = (text: string) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 }, children: [new TextRun({ text, italics: true, size: SMALL })] });

function table({ caption: title, headers, rows, widths }: Extract<ProcedureBlock, { kind: 'table' }>): (Paragraph | Table)[] {
  const shares = widths ?? headers.map(() => 1), whole = shares.reduce((sum, share) => sum + share, 0), columns = shares.map((share) => Math.floor(TEXT * TWIPS * share / whole));
  const cell = (text: string, header: boolean, at: number) => new TableCell({ width: { size: columns[at]!, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { top: 30, bottom: 30, left: 60, right: 60 },
    ...(header ? { shading: { fill: 'E6E6E6' } } : {}),
    children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text, bold: header, size: SMALL })] })] });
  return [
    new Paragraph({ keepNext: true, spacing: { before: 120, after: 60 }, children: [new TextRun({ text: title, bold: true, size: SMALL })] }),
    new Table({ width: { size: columns.reduce((sum, width) => sum + width, 0), type: WidthType.DXA }, layout: TableLayoutType.FIXED, columnWidths: columns, borders: BORDERS, rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((text, at) => cell(text, true, at)) }),
      ...rows.map((row) => new TableRow({ cantSplit: true, children: row.map((text, at) => cell(text, false, at)) })),
    ] }),
    new Paragraph({ spacing: { after: 120 }, children: [] }),
  ];
}

/** The Word file of a procedure explained step by step: its texts, equations, tables and figures. */
export async function procedureWord(title: string, blocks: readonly ProcedureBlock[]): Promise<Uint8Array> {
  const children: (Paragraph | Table)[] = [new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: title, bold: true, size: 32, color: '000000' })] })];
  for (const block of blocks) {
    if (block.kind === 'heading') children.push(new Paragraph({ heading: block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, keepNext: true, spacing: { before: block.level === 1 ? 240 : 160, after: 80 },
      children: [new TextRun({ text: block.text, bold: true, size: block.level === 1 ? 26 : 22, color: '000000' })] }));
    else if (block.kind === 'paragraph') children.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 100 }, children: [new TextRun({ text: block.text, size: SIZE })] }));
    else if (block.kind === 'equation') children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 100 }, children: [new WordMath({ children: block.parts.map((part) =>
      typeof part === 'string' ? new MathRun(part) : new MathFraction({ numerator: [new MathRun(part.numerator)], denominator: [new MathRun(part.denominator)] })) })] }));
    else if (block.kind === 'table') children.push(...table(block));
    else {
      const image = await picture(block.svg, Math.round(TEXT * (block.width ?? 1)), block.height);
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 0 },
        children: [new ImageRun({ type: 'png', data: image.png, transformation: { width: image.width, height: image.height }, altText: { title: block.caption, name: block.caption, description: block.caption } })] }), caption(block.caption));
    }
  }
  return Packer.toBuffer(new Document({ creator: 'APP ALBA', title, styles: { default: { document: { run: { font: 'Calibri', size: SIZE, color: '000000' } } } },
    sections: [{ properties: { page: { size: PAGE, margin: { top: 1000, bottom: 1000, left: 1150, right: 1150, footer: 450 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ['Página ', PageNumber.CURRENT], size: SMALL })] })] }) },
      children }] }));
}
