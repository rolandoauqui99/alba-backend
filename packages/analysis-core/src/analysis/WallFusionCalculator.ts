import type {TransverseLengthLimiter} from './TransverseLength.js';
import type { GeometryQuery, GeometrySelector } from '../contracts/GeometrySource.js';
import { WallFusionService, type EndSectionOptions, type SectionPlacement, type WallFusionResult } from './WallFusionService.js';

export interface WallFusionCalculationOptions {
  sources: { mainWalls: GeometrySelector; transverseWalls: GeometrySelector; endElements: GeometrySelector };
  directions?: 'main' | 'both';
  transformationFactor: number;
  /** Placement of flanges and transformed columns across the wall; 'adjacent' by default. */
  placement?: SectionPlacement;
  lengthLimiter: TransverseLengthLimiter;
}
export interface WallFusionCalculation {
  main: WallFusionResult[];
  reverse: WallFusionResult[];
  results: WallFusionResult[];
  tags: Record<string, string | null>;
}

/** Reads and calculates sections without depending on CAD drawing, paths or report formats. */
export class WallFusionCalculator {
  static async calculate(query: GeometryQuery, options: WallFusionCalculationOptions): Promise<WallFusionCalculation> {
    const directions = options.directions ?? 'main';
    if (directions !== 'main' && directions !== 'both') throw new Error('directions debe ser main o both.');
    if (!(options.transformationFactor > 0) || !Number.isFinite(options.transformationFactor)) throw new Error('transformationFactor debe ser positivo.');
    const { sources } = options;
    const [mainWalls, transverseWalls, endElements] = await Promise.all([
      sources.mainWalls.resolve(query), sources.transverseWalls.resolve(query), sources.endElements.resolve(query),
    ]);
    if (directions === 'both') {
      const mainHandles = new Set(mainWalls.map(wall => wall.handle));
      const overlap = transverseWalls.find(wall => mainHandles.has(wall.handle));
      if (overlap) throw new Error(`El muro ${overlap.handle} aparece en ambas direcciones; revisa sources.`);
    }
    const handles = [...mainWalls, ...(directions === 'both' ? transverseWalls : [])].map(wall => wall.handle);
    if (!handles.length) throw new Error('No se encontraron muros principales.');
    const tags = await query.getTagsByHandles(handles);
    const eligible = new Set(endElements.map(element => element.handle));
    const section: EndSectionOptions = { transformationFactor: options.transformationFactor, ...(options.placement ? { placement: options.placement } : {}) };
    const main = WallFusionService.fuseAllWithEndSections(mainWalls, transverseWalls, endElements, eligible, options.lengthLimiter, section);
    const reverse = directions === 'both'
      ? WallFusionService.fuseAllWithEndSections(transverseWalls, mainWalls, endElements, eligible, options.lengthLimiter, section) : [];
    return { main, reverse, results: [...main, ...reverse], tags };
  }
}
