import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, PageOrientation, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType } from 'docx';

/** Images of a program beside one another, PNG, each under what it is of and with its share of the width; as many to a row as columns, if fewer come. */
export interface CaptureRow { images: readonly { label?: string; png: Uint8Array; share?: number }[]; columns?: number; tall?: number }
export interface CaptureCard { title?: string; rows: readonly CaptureRow[] }
/** Cards on pages of a way, under a title when they start a part of the document. */
export interface CaptureSection { title?: string; landscape: boolean; cards: readonly CaptureCard[] }

/** An A4 page in twentieths of a point, and the width of its text in px at 96 to the inch, upright and sideways. */
const PAGE = { width: 11906, height: 16838 }, UPRIGHT = 672, SIDEWAYS = 1000, TWIPS = 15;
const SMALL = 18;
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'C8C8C8' };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: LINE, insideVertical: LINE };
const size = (png: Uint8Array) => { const header = new DataView(png.buffer, png.byteOffset, png.byteLength); return { width: header.getUint32(16), height: header.getUint32(20) }; };

/** As large as it is at most: what is written in it blurs when stretched. */
function picture(png: Uint8Array, name: string, room: number, tall: number): ImageRun {
  const { width, height } = size(png), scale = Math.min(1, room / width, tall / height);
  return new ImageRun({ type: 'png', data: png, transformation: { width: Math.round(width * scale), height: Math.round(height * scale) }, altText: { title: name, name, description: name } });
}

function card({ title, rows }: CaptureCard, width: number, tallest: number): Table {
  // A grid that any row of one, two or three images can share.
  const units = 12, unit = Math.floor(width * TWIPS / units);
  return new Table({ width: { size: unit * units, type: WidthType.DXA }, layout: TableLayoutType.FIXED, columnWidths: Array<number>(units).fill(unit), borders: BORDERS, rows: [
    ...(title ? [new TableRow({ cantSplit: true, children: [new TableCell({ columnSpan: units, shading: { fill: 'E6E6E6' }, margins: { top: 20, bottom: 20, left: 100, right: 100 },
      children: [new Paragraph({ keepNext: true, spacing: { after: 0 }, children: [new TextRun({ text: title, bold: true, size: 22 })] })] })] })] : []),
    ...rows.flatMap(({ images, columns = images.length, tall = tallest }, index) => {
      const cells = [...images, ...Array<undefined>(Math.max(0, columns - images.length)).fill(undefined)];
      const whole = cells.reduce((sum, image) => sum + (image?.share ?? 1), 0), spans = cells.map((image) => Math.round(units * (image?.share ?? 1) / whole));
      const last = index === rows.length - 1;
      return [
        ...(images.some((image) => image.label) ? [new TableRow({ cantSplit: true, children: cells.map((image, at) => new TableCell({ columnSpan: spans[at]!, shading: { fill: 'F2F2F2' }, margins: { top: 20, bottom: 20, left: 70, right: 70 },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 0 }, children: [new TextRun({ text: image?.label ?? '', bold: true, size: SMALL })] })] })) })] : []),
        new TableRow({ cantSplit: true, children: cells.map((image, at) => new TableCell({ columnSpan: spans[at]!, verticalAlign: VerticalAlign.CENTER, margins: { top: 60, bottom: 60, left: 60, right: 60 },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: !last, spacing: { after: 0 }, children: image ? [picture(image.png, image.label ?? title ?? 'Captura', width * spans[at]! / units - 10, tall)] : [] })] })) }),
      ];
    }),
  ] });
}

/** The Word file with the captures of a program, each on its card and no card parted between two pages. */
export function capturesWord(title: string, sections: readonly CaptureSection[]): Promise<Uint8Array> {
  const gap = () => new Paragraph({ spacing: { before: 0, after: 0, line: 160, lineRule: 'exact' }, children: [new TextRun({ text: '', size: 2 })] });
  return Packer.toBuffer(new Document({ creator: 'APP ALBA', title, styles: { default: { document: { run: { font: 'Calibri', size: SMALL, color: '000000' } } } },
    sections: sections.map(({ title: heading, landscape, cards }) => ({
      properties: { page: { size: { ...PAGE, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 700, bottom: 700, left: landscape ? 900 : 913, right: landscape ? 900 : 913, footer: 350 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ['Página ', PageNumber.CURRENT], size: SMALL })] })] }) },
      children: [
        ...(heading ? [new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 0, after: 0 }, children: [new TextRun({ text: heading, bold: true, size: 28, color: '000000' })] })] : []),
        ...cards.flatMap((each) => [gap(), card(each, landscape ? SIDEWAYS : UPRIGHT, landscape ? 560 : 880)]),
        gap(),
      ],
    })) }));
}
