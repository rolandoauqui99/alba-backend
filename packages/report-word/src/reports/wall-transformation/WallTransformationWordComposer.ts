import {
  Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
  ImageRun, Math as Equation, MathRun, MathFraction, MathSubScript,
  Footer, PageNumber, AlignmentType, BorderStyle, TableLayoutType, VerticalAlign,
} from 'docx';
import { maxWidth, minWidth, toRing } from '@app-alba/analysis-core';
import type { WallTransformationDocumentData } from './WallTransformationReportData.js';
import type { WallTransformationFigure } from './WallTransformationFigureRenderer.js';

const CONTENT_WIDTH = 10080;

/** Concise values and editable tables/equations; no calculation or generic explanatory prose. */
export class WallTransformationWordComposer {
  compose(data: WallTransformationDocumentData, figures: readonly (WallTransformationFigure | Buffer)[] = []): Document {
    const { input, options } = data;
    const s = input.units.lengthScale;
    const L = input.units.length;
    const number = (value: number) => {
      if (input.formatNumber) return input.formatNumber(value);
      // Never turn a small nonzero inertia/area into an apparent zero.
      if (value !== 0 && Math.abs(value) < 10 ** -data.decimals) {
        return value.toExponential(Math.max(2, data.decimals)).replace('.', ',');
      }
      return value.toLocaleString('es-PE', { minimumFractionDigits: data.decimals, maximumFractionDigits: data.decimals });
    };
    const p = (text: string) => new Paragraph({ text, spacing: { after: 100 } });
    const sub = (symbol: string, index: string) => new MathSubScript({ children: [new MathRun(symbol)], subScript: [new MathRun(index)] });
    const h = (text: string) => new Paragraph({ style: 'Normal', children: [new TextRun({ text, bold: true, size: 24 })],
      keepNext: true, spacing: { before: 160, after: 90 } });
    const table = (headers: string[], rows: string[][], weights?: number[]) => {
      const proportions = weights ?? headers.map(() => 1);
      const sum = proportions.reduce((a, b) => a + b, 0);
      const widths = proportions.map(w => Math.floor(CONTENT_WIDTH * w / sum));
      widths[widths.length - 1]! += CONTENT_WIDTH - widths.reduce((a, b) => a + b, 0);
      const border = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };
      return new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA },
        layout: TableLayoutType.FIXED, columnWidths: widths,
        borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
        rows: [headers, ...rows].map((values, index) => new TableRow({ tableHeader: index === 0, cantSplit: true,
          children: values.map((text, column) => new TableCell({
            width: { size: widths[column]!, type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 90, right: 90 }, verticalAlign: VerticalAlign.CENTER,
            shading: { fill: index === 0 ? 'E9EDF0' : 'FFFFFF' },
            children: [new Paragraph({ alignment: AlignmentType.CENTER,
              children: [new TextRun({ text, bold: index === 0, size: headers.length >= 6 ? 20 : 22 })],
              spacing: { after: 0, before: 0, line: 240 } })],
          })) })) });
    };
    const factor = input.materials.concreteModulus / input.materials.masonryModulus;
    const title = options.title || 'Secciones transformadas';
    const children: (Paragraph | Table)[] = [
      new Paragraph({ style: 'Normal', children: [new TextRun({ text: title, bold: true, size: 34 })], spacing: { after: 100 } }),
      p(`${input.projectId}${options.author ? `, ${options.author}` : ''}`),
      table([`Em (${input.units.stress})`, `Ec (${input.units.stress})`], [[
        number(input.materials.masonryModulus * input.units.stressScale),
        number(input.materials.concreteModulus * input.units.stressScale),
      ]]),
      new Paragraph({ spacing: { before: 100, after: 100 }, children: [new Equation({ children: [
        new MathRun('n = '), new MathFraction({
          numerator: [new MathSubScript({ children: [new MathRun('E')], subScript: [new MathRun('c')] })],
          denominator: [new MathSubScript({ children: [new MathRun('E')], subScript: [new MathRun('m')] })],
        }), new MathRun(` = ${number(factor)};    `), sub('A', 'eq'), new MathRun(' = n '), sub('A', 'c'),
      ] })] }),
    ];
    if (input.transverseLengthRule === 'default') children.push(new Paragraph({
      spacing: { before: 100, after: 100 }, children: [new Equation({ children: [
        sub('L', 'aporte'), new MathRun(' = min('),
        new MathFraction({ numerator: [sub('L', 'na')], denominator: [new MathRun('2')] }),
        new MathRun(', max(6t, '),
        new MathFraction({ numerator: [sub('L', 'na')], denominator: [new MathRun('4')] }),
        new MathRun('))'),
      ] })] }), p('Lna: longitud no arriostrada.'));
    else if (input.transverseCriterion?.trim()) children.push(new Paragraph({
      spacing: { before: 100, after: 100 }, children: [new Equation({ children: [new MathRun(input.transverseCriterion.trim())] })],
    }));

    data.walls.forEach((wall, index) => {
      const ring = toRing(wall.result.reference);
      const t = wall.trace;
      children.push(new Paragraph({ style: 'Normal', children: [new TextRun({ text: `Muro ${wall.tag}`, bold: true, size: 28 })],
        pageBreakBefore: index > 0, keepNext: true, spacing: { before: 180, after: 80 } }),
      new Paragraph({ spacing: { after: 100 }, children: [new Equation({ children: [
        new MathRun(`L = ${number(maxWidth(ring) * s)} ${L};    t = ${number(minWidth(ring) * s)} ${L}`),
      ] })] }));

      if (options.includeFigures) {
        const figure = figures[index];
        if (!figure) throw new Error(`Falta la figura del muro ${wall.tag}.`);
        const width = 672; // Full content width: seven inches at 96px/in.
        const aspect = Buffer.isBuffer(figure) ? figure.readUInt32BE(20) / figure.readUInt32BE(16) : figure.height / figure.width;
        const transformation = { width, height: Math.round(width * aspect) };
        const image = Buffer.isBuffer(figure)
          ? new ImageRun({ type: 'png', data: figure, transformation, altText: { title: `Seccion ${wall.tag}`, description: 'Contorno final, centroide C y ejes globales X e Y', name: wall.tag } })
          : new ImageRun({ type: 'svg', data: figure.svg, fallback: { type: 'png', data: figure.png }, transformation,
            altText: { title: `Seccion ${wall.tag}`, description: 'Contorno final, centroide C y ejes globales X e Y', name: wall.tag } });
        children.push(new Paragraph({ children: [image], alignment: AlignmentType.CENTER,
          spacing: { after: 60 }, keepNext: true }));
      }

      if (t.effectiveContributions.length) children.push(h('Aportes transversales'),
        table(['Muro', `t (${L})`, `Longitud no arriostrada (${L})`, `Longitud de aporte (${L})`],
          t.effectiveContributions.map(part => [input.tags[part.sourceHandle] || part.sourceHandle,
            number(part.thickness * s), number(part.boundedLength * s), number(part.usedLength * s)]),
          [1, 0.8, 1.7, 1.5]));

      children.push(h(input.frameSections ? 'Propiedades asignadas al modelo' : 'Propiedades de sección en ejes CSI'),
        table([`A (${L}²)`, `AS2 (${L}²)`, `AS3 (${L}²)`, `I22 (${L}⁴)`, `I33 (${L}⁴)`], [[
          number(wall.frame.area * s * s), number(wall.frame.as2 * s * s), number(wall.frame.as3 * s * s),
          number(wall.frame.i22 * s ** 4), number(wall.frame.i33 * s ** 4),
        ]]));
    });
    return new Document({ creator: options.author || 'APP ALBA', title,
      styles: { default: { document: { run: { font: 'Calibri', size: 22, color: '000000' }, paragraph: { spacing: { line: 240 } } } } },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 913, right: 913 } } },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
          children: [new TextRun({ children: ['Página ', PageNumber.CURRENT], size: 18 })] })] }) }, children }] });
  }
}
