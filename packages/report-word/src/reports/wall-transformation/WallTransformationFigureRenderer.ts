import sharp from 'sharp';
import { mainAxisAngle, rotateRing, boundingBox, type Ring } from '@app-alba/analysis-core';
import type { WallTransformationDocumentData } from './WallTransformationReportData.js';

export interface WallTransformationFigure {
  svg: Buffer;
  png: Buffer;
  width: number;
  height: number;
}

/** One full-width final section. SVG keeps contours/text sharp at any Word zoom. */
export class WallTransformationFigureRenderer {
  async renderVector(wall: WallTransformationDocumentData['walls'][number]): Promise<WallTransformationFigure> {
    const angle = mainAxisAngle(wall.result.reference.points);
    const pivot = wall.result.reference.points[0]!;
    const local = (ring: Ring) => rotateRing(ring.map(p => ({ x: p.x - pivot.x, y: p.y - pivot.y })), -angle, { x: 0, y: 0 });
    const rings = wall.trace.finalSection.map(local);
    const bounds = boundingBox(rings.flat());
    const width = 1800;
    const dx = Math.max(bounds.xMax - bounds.xMin, 1e-9);
    const dy = Math.max(bounds.yMax - bounds.yMin, 1e-9);
    const height = Math.min(1000, Math.max(600, Math.round(1440 * dy / dx + 330)));
    const scale = Math.min((width - 360) / dx, (height - 330) / dy);
    const x = (value: number) => width / 2 + (value - (bounds.xMin + bounds.xMax) / 2) * scale;
    const y = (value: number) => height / 2 - (value - (bounds.yMin + bounds.yMax) / 2) * scale;
    const polygons = rings.map(ring => `<polygon points="${ring.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}" fill="#e7f0f5" stroke="#24485d" stroke-width="5"/>`).join('');
    const center = local([{ x: wall.properties.Cx, y: wall.properties.Cy }])[0]!;
    const cx = x(center.x), cy = y(center.y);
    // Global X/Y axes transported with the rotated drawing; matches the property table.
    const axes = [
      { label: 'X', ux: Math.cos(angle), uy: Math.sin(angle) },
      { label: 'Y', ux: Math.sin(angle), uy: -Math.cos(angle) },
    ].map(axis => `<line x1="${cx - 78 * axis.ux}" y1="${cy - 78 * axis.uy}" x2="${cx + 112 * axis.ux}" y2="${cy + 112 * axis.uy}" stroke="#111" stroke-width="3" stroke-dasharray="12 7"/>
      <text x="${cx + 140 * axis.ux}" y="${cy + 140 * axis.uy + 12}" text-anchor="middle" font-size="42">${axis.label}</text>`).join('');
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <title>Seccion transformada</title><rect width="${width}" height="${height}" fill="white"/>
      <g font-family="Arial" fill="#111">${polygons}${axes}<circle cx="${cx}" cy="${cy}" r="8" fill="#111"/>
      <text x="${cx + 20}" y="${cy - 20}" font-size="42" font-weight="bold">C</text></g></svg>`);
    // Compatibility fallback: 3600px wide, over 500dpi at a 7-inch display width.
    const png = await sharp(svg, { density: 192 }).png().toBuffer();
    return { svg, png, width, height };
  }

  /** Retains the original PNG API for callers outside the Word exporter. */
  async render(wall: WallTransformationDocumentData['walls'][number], _lengthScale: number, _unit: string): Promise<Buffer> {
    return (await this.renderVector(wall)).png;
  }
}
