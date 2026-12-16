import { cellPieces } from '../tributary/lintelPieces.js';
import type {FloorWeightResult} from './types.js';
import { slabPanelId } from '../tributary/SlabPanelAssignments.js';
import {slabTributaryResolver} from '../tributary/SlabPanelAssignments.js';
import type { GeometryQuery } from '../../contracts/GeometrySource.js';
import { TributaryAreaService } from '../tributary/TributaryAreaService.js';
import { FloorMassCalculator } from './FloorMassCalculator.js';
import { FloorMassGeometrySource } from './FloorMassGeometrySource.js';
import type { FloorCenterOfMassOptions, FloorCenterOfMassResult } from './types.js';
import type { FloorMassGeometryLoadResult } from './FloorMassGeometrySource.js';
import type { TributaryAnalysisResult } from '../tributary/types.js';

/** Loads geometry and computes contributions without evaluating mass properties. */
export class FloorWeightService {
    static async calculate(
        query: GeometryQuery,
        options: FloorCenterOfMassOptions,
    ): Promise<FloorWeightResult> {
        const loaded = await FloorMassGeometrySource.load(
            query,
            options.sources,
            options.closureTolerance,
        );
        const tributary = TributaryAreaService.analyzeGeometry(loaded.sourceGeometry, {
            slabBehavior:slabTributaryResolver(options.slab,options.slab.thickness,options.slabAssignments),
            ...(options.closureTolerance !== undefined
                ? { closureTolerance: options.closureTolerance }
                : {}),
        });
        return this.calculatePrepared(loaded, tributary, options);
    }

    /** Reuse the exact tributary cells displayed/exported by a project workflow. */
    static calculatePrepared(
        loaded: FloorMassGeometryLoadResult,
        tributary: TributaryAnalysisResult,
        options: FloorCenterOfMassOptions,
    ): FloorWeightResult {
        const geometry = {
            ...loaded.geometry,
            // Each cell in its pieces: what a lintel carries to the wall is known apart, the wall's total the same.
            tributaryAreas: tributary.slabs.flatMap((slab) => slab.cells.flatMap((cell) => cellPieces(cell).map((piece) => ({
                ...(options.present ? { panelId: slabPanelId(slab.slabPolygon) } : {}),
                wallHandle: cell.supportHandle,
                wallTag: loaded.geometry.walls.find((wall) =>
                    wall.geometry.handle === cell.supportHandle,
                )?.tag ?? null,
                polygon: piece.polygon,
                area: piece.area,
                ...(piece.lintelHandle ? { lintelHandle: piece.lintelHandle } : {}),
            })))),
        };
        return FloorMassCalculator.calculateWeights(
            geometry,
            options,
            [...loaded.warnings, ...tributary.warnings],
        );
    }
}
