import { access, mkdir, writeFile, rename, unlink, link } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Packer } from 'docx';
import { WallTransformationReportData, type WallTransformationReportInput } from './WallTransformationReportData.js';
import { WallTransformationFigureRenderer, type WallTransformationFigure } from './WallTransformationFigureRenderer.js';
import { WallTransformationWordComposer } from './WallTransformationWordComposer.js';
import type { WallTransformationReportOptions } from './WallTransformationReportOptions.js';

/** Coordinates report-only collaborators and writes exactly the selected output path. */
export class WallTransformationWordExporter {
  constructor(private readonly data = new WallTransformationReportData(), private readonly figures = new WallTransformationFigureRenderer(),
    private readonly composer = new WallTransformationWordComposer()) {}
  async export(input: WallTransformationReportInput, options: WallTransformationReportOptions) {
    const prepared = this.data.prepare(input, options);
    if (options.overwrite === false) {
      const exists = await access(options.filePath).then(() => true, () => false);
      if (exists) throw new Error('El informe Word ya existe. Activa overwrite para reemplazarlo.');
    }
    const figures: WallTransformationFigure[] = [];
    if (options.includeFigures) {
      for (const wall of prepared.walls) figures.push(await this.figures.renderVector(wall));
    }
    const buffer = await Packer.toBuffer(this.composer.compose(prepared, figures));
    await mkdir(dirname(options.filePath), { recursive: true });
    const temporary = join(dirname(options.filePath), `.alba-word-${randomUUID()}.docx`);
    try {
      await writeFile(temporary, buffer, { flag: 'wx' });
      if (options.overwrite === false) { await link(temporary, options.filePath); await unlink(temporary); }
      else await rename(temporary, options.filePath);
    } finally { await unlink(temporary).catch(() => {}); }
    return { filePath: options.filePath, wallCount: prepared.walls.length };
  }
}
