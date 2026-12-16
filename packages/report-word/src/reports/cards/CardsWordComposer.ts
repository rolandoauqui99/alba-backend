import { AlignmentType, BorderStyle, Document, Footer, ImageRun, PageNumber, Paragraph, TabStopType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType } from 'docx';

/** A drawing, a PNG, with what it is of and its size on the page, in px at 96 to the inch. */
export interface CardView { label: string; png: Uint8Array; width: number; height: number }
/** Values of one kind. */
export interface CardGroup { title: string; rows: readonly { label: string; value: string; unit: string }[] }
/** An element: its drawings, beside (each with the room its width asks for when fitted) or below one another, and at their right its values, by kind or in a table; none, not written. */
export interface Card { title: string; note: string; beside: boolean; fitted?: boolean; views: readonly CardView[]; groups: readonly CardGroup[]; table?: CardTable }
/** A row of values for each thing, under what they are all of when it has a title. */
export interface CardTable { title?: string; columns: readonly { label: string; unit: string }[]; rows: readonly (readonly string[])[] }

/** Seven inches, and what the values of an element take of them. */
const CONTENT_WIDTH = 10080, ASIDE_WIDTH = 2760;
/** The columns of a summary that say what each row is of. */
const NAMES = 2;
/** Nine points: nothing is written smaller. */
const SMALL = 18;
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'C9CED2' };
const NO_LINE = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const SHADE = { fill: 'E9EDF0' }, LABEL_SHADE = { fill: 'F5F7F8' };

/** Equal columns that add up to a width. */
const columns = (count: number, width: number) => Array.from({ length: count }, (_, index) => Math.floor(width / count) + (index === count - 1 ? width % count : 0));
const gap = (points: number) => new Paragraph({ spacing: { before: 0, after: 0, line: points * 20, lineRule: 'exact' }, children: [new TextRun({ text: '', size: 2 })] });
/** Columns that share a width by the longest text of each. */
const columnsFor = (texts: readonly (readonly string[])[], width: number): number[] => shares(texts.map((own) => 2 + Math.max(...own.map((text) => text.length))), width);
/** A width shared in proportion to some sizes. */
function shares(sizes: readonly number[], width: number): number[] {
  const whole = sizes.reduce((sum, size) => sum + size, 0);
  const widths = sizes.map((size) => Math.floor(width * size / whole));
  widths[widths.length - 1]! += width - widths.reduce((sum, size) => sum + size, 0);
  return widths;
}
/** A table of fixed columns as wide as the text. */
const table = (columnWidths: number[], rows: TableRow[], inside: typeof LINE | typeof NO_LINE) => new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA }, layout: TableLayoutType.FIXED, columnWidths, rows,
  borders: { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: inside, insideVertical: inside } });

/** What all the elements measure and then each one, on a card that is never parted between two pages. */
export class CardsWordComposer {
  compose(title: string, cards: readonly Card[], summaries: readonly CardTable[] = []): Document {
    return new Document({ creator: 'APP ALBA', title,
      styles: { default: { document: { run: { font: 'Calibri', size: SMALL, color: '000000' } } } },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 720, bottom: 720, left: 913, right: 913, footer: 340 } } },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
          children: [new TextRun({ children: ['Página ', PageNumber.CURRENT], size: SMALL })] })] }) },
        children: [...summaries.filter((summary) => summary.rows.length).flatMap((summary) => [this.summary(summary), gap(12)]), ...cards.flatMap((card) => [this.card(card), gap(8)])] }] });
  }

  private summary({ title, columns: heads, rows }: CardTable): Table {
    const texts = heads.map(({ label, unit }, index) => [label, `(${unit})`, ...rows.map((row) => row[index]!)]);
    const names = texts.slice(0, NAMES).map((own) => Math.min(2200, Math.max(900, 140 + 95 * Math.max(...own.map((text) => text.length)))));
    const widths = [...names, ...columnsFor(texts.slice(NAMES), CONTENT_WIDTH - names.reduce((sum, width) => sum + width, 0))];
    const cell = (column: number, lines: readonly string[], head: boolean) => new TableCell({ width: { size: widths[column]!, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
      margins: { top: 20, bottom: 20, left: 70, right: 70 }, ...(head ? { shading: SHADE } : {}),
      children: lines.map((text, line) => new Paragraph({ alignment: column < NAMES ? AlignmentType.LEFT : AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text, size: SMALL, bold: head && !line })] })) });
    return table(widths, [
      ...(title ? [new TableRow({ tableHeader: true, cantSplit: true, children: [new TableCell({ columnSpan: heads.length, width: { size: CONTENT_WIDTH, type: WidthType.DXA }, shading: SHADE, margins: { top: 20, bottom: 20, left: 70, right: 70 },
        children: [new Paragraph({ keepNext: true, spacing: { after: 0 }, children: [new TextRun({ text: title, bold: true, size: 20 })] })] })] })] : []),
      new TableRow({ tableHeader: true, cantSplit: true, children: heads.map(({ label, unit }, column) => cell(column, unit ? [label, `(${unit})`] : [label], true)) }),
      ...rows.map((row) => new TableRow({ cantSplit: true, children: row.map((text, column) => cell(column, [text], false)) })),
    ], LINE);
  }

  private card({ title, note, beside, fitted, views, groups, table: values }: Card): Table {
    const aside = groups.length || values ? ASIDE_WIDTH : 0, drawings = beside && fitted ? shares(views.map((view) => view.width), CONTENT_WIDTH - aside) : columns(beside ? views.length : 1, CONTENT_WIDTH - aside);
    const bands = beside ? [views] : views.map((view) => [view]);
    return table([...drawings, ...(aside ? [aside] : [])], [
      new TableRow({ cantSplit: true, children: [new TableCell({ columnSpan: drawings.length + (aside ? 1 : 0), width: { size: CONTENT_WIDTH, type: WidthType.DXA },
        shading: SHADE, verticalAlign: VerticalAlign.CENTER, margins: { top: 20, bottom: 20, left: 100, right: 100 },
        children: [new Paragraph({ keepNext: true, spacing: { after: 0 }, tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH - 200 }],
          children: [new TextRun({ text: title, bold: true, size: 22 }), new TextRun({ text: `\t${note}`, size: 20 })] })] })] }),
      ...bands.flatMap((band, index) => [
        new TableRow({ cantSplit: true, children: [
          ...band.map((view, column) => this.label(view, drawings[column]!)),
          // Beside all the drawings, whatever the rows they take.
          ...(aside && !index ? [new TableCell({ rowSpan: bands.length * 2, width: { size: aside, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, margins: { top: 40, bottom: 60, left: 120, right: 120 },
            borders: { left: LINE }, children: [...this.groups(groups), ...(values ? this.values(values) : [])] })] : []),
        ] }),
        new TableRow({ cantSplit: true, children: band.map((view, column) => this.drawing(title, view, drawings[column]!, index < bands.length - 1)) }),
      ]),
    ], NO_LINE);
  }

  private label({ label }: CardView, width: number): TableCell {
    return new TableCell({ width: { size: width, type: WidthType.DXA }, shading: LABEL_SHADE, verticalAlign: VerticalAlign.CENTER, margins: { top: 20, bottom: 20, left: 70, right: 70 },
      borders: { top: LINE, bottom: LINE, left: LINE, right: LINE },
      children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 0 }, children: [new TextRun({ text: label, size: SMALL, bold: true })] })] });
  }

  /** `kept` with what follows it, unless it is the last of its card. */
  private drawing(title: string, { label, png, width, height }: CardView, cell: number, kept: boolean): TableCell {
    const name = `${title}, ${label}`;
    return new TableCell({ width: { size: cell, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { top: 60, bottom: 60, left: 0, right: 0 }, borders: { left: LINE, right: LINE },
      children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: kept, spacing: { after: 0 }, children: [new ImageRun({ type: 'png', data: png,
        transformation: { width: Math.round(width), height: Math.round(height) }, altText: { title: name, name, description: name } })] })] });
  }

  /** Symbol, value and unit on a line each, under what they are. */
  private groups(groups: readonly CardGroup[]): Paragraph[] {
    const inner = ASIDE_WIDTH - 240;
    return groups.flatMap(({ title, rows }, index) => [
      new Paragraph({ spacing: { before: index ? 60 : 0, after: 0 }, border: { bottom: LINE }, children: [new TextRun({ text: title, bold: true, size: SMALL })] }),
      ...rows.map(({ label, value, unit }) => new Paragraph({ spacing: { after: 0 }, tabStops: [{ type: TabStopType.RIGHT, position: inner - 520 }, { type: TabStopType.LEFT, position: inner - 440 }],
        children: [new TextRun({ text: `${label}\t${value}\t${unit}`, size: SMALL })] })),
    ]);
  }

  /** A line for each row, its values one under another. */
  private values({ columns: heads, rows }: CardTable): Paragraph[] {
    const each = (ASIDE_WIDTH - 240) / heads.length, tabStops = heads.slice(1).map((_, index) => ({ type: TabStopType.RIGHT, position: Math.round((index + 2) * each) }));
    const line = (texts: readonly string[], head: boolean) => new Paragraph({ tabStops, spacing: { after: head ? 20 : 0 }, ...(head ? { border: { bottom: LINE } } : {}), children: [new TextRun({ text: texts.join('\t'), size: SMALL, bold: head })] });
    return [line(heads.map(({ label, unit }) => unit ? `${label} (${unit})` : label), true), ...rows.map((row) => line(row, false))];
  }
}
