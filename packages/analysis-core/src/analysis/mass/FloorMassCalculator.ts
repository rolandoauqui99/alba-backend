import {floorMassProperties} from './MassProperties.js';
import { stairContributions } from './StairContributions.js';
import type {FloorWeightResult, WallCoatingItem } from './types.js';
import {slabPanelId,slabRegimeResolver} from '../tributary/SlabPanelAssignments.js';
import { Polygon } from '@rolandoauqui99/geometry-ts';
import { areaWeightContributions } from './AreaWeightCalculator.js';
import { wallCoatingContributions, type CoatingHost } from './WallCoatingCalculator.js';
import { maxWidth, minWidth, toRing } from '../geometryMath.js';
import { requiredSillHeight, sillHeightFields } from './SillHeight.js';
import { requiredLintelDepth } from './LintelDepth.js';
import type {
    FloorCenterOfMassOptions,
    FloorCenterOfMassResult,
    FloorMassContribution,
    FloorMassElementKind,
    FloorMassGeometry,
    SpecificWeight,
    TaggedFloorGeometry,
} from './types.js';

export type FloorMassCalculationOptions = Omit<FloorCenterOfMassOptions, 'sources' | 'closureTolerance'>;

/** Shared weight engine; the legacy calculate facade separately enriches spatial properties. */
export class FloorMassCalculator {
    static calculate(geometry:FloorMassGeometry,options:FloorMassCalculationOptions,sourceWarnings:string[]=[]):FloorCenterOfMassResult {
        return floorMassProperties(this.calculateWeights(geometry,options,sourceWarnings));
    }
    static calculateWeights(
        geometry: FloorMassGeometry,
        options: FloorMassCalculationOptions,
        sourceWarnings: string[] = [],
    ): FloorWeightResult {
        validateOptions(options);
        if (options.present) geometry = onThisStorey(geometry, options.present);
        const warnings = [...sourceWarnings];
        const contributions: FloorMassContribution[] = [];
        const supportMetrics = new Map<string, PolygonMetrics>();
        const coatingHosts: CoatingHost[] = [];

        for (const wall of geometry.walls) {
            const metrics = polygonMetrics(wall, warnings);
            if (!metrics) continue;
            supportMetrics.set(wall.geometry.handle, metrics);
            coatingHosts.push({ element: wall, kind: 'wall', ...metrics, planArea: metrics.area, faceLength: maxWidth(toRing(wall.geometry)), faceHeight: options.strategy.verticalElementHeight });
            const masonryWeight = resolveSpecificWeight(options.specificWeights.masonry, 'wall', wall);
            const bondBeamDepth = options.bondBeamDepth ?? options.slab.thickness;
            const hasBondBeam = !options.wallsWithoutBondBeam?.includes(wall.sourceHandle ?? wall.geometry.handle);
            const wallHeight = options.strategy.verticalElementHeight + (!hasBondBeam && options.includeBondBeams !== false ? bondBeamDepth : 0);
            contributions.push(volumeContribution(
                'wall',
                wall,
                metrics,
                metrics.area * wallHeight,
                masonryWeight,
                [{ name: 'area_planta', value: metrics.area, dimension: 'area' }, { name: 'altura_tributaria', value: wallHeight, dimension: 'length' }],
            ));

            if (options.includePlaster !== false && options.plasterThickness > 0) {
                const plasterWeight = resolveSpecificWeight(options.specificWeights.plaster, 'plaster', wall);
                const volume = maxWidth(toRing(wall.geometry))
                    * options.strategy.verticalElementHeight
                    * 2
                    * options.plasterThickness;
                contributions.push(volumeContribution('plaster', wall, metrics, volume, plasterWeight, [
                    { name: 'longitud', value: maxWidth(toRing(wall.geometry)), dimension: 'length' },
                    { name: 'altura_tributaria', value: options.strategy.verticalElementHeight, dimension: 'length' },
                    { name: 'caras', value: 2, dimension: 'dimensionless' }, { name: 'espesor', value: options.plasterThickness, dimension: 'length' },
                ]));
            }

            if (hasBondBeam && options.includeBondBeams !== false) {
                const concreteWeight = resolveSpecificWeight(options.specificWeights.concrete, 'bond-beam', wall);
                const volume = metrics.area * bondBeamDepth;
                contributions.push(volumeContribution('bond-beam', wall, metrics, volume, concreteWeight, [
                    { name: 'area_planta', value: metrics.area, dimension: 'area' }, { name: 'altura_solera', value: bondBeamDepth, dimension: 'length' },
                ]));
            }
        }

        for (const lintel of geometry.lintels) {
            const metrics = polygonMetrics(lintel, warnings);
            if (metrics) supportMetrics.set(lintel.geometry.handle, metrics);
        }
        const supports = new Map([...geometry.walls, ...geometry.lintels]
            .map((support) => [support.geometry.handle, support]));
        for (const loadArea of geometry.tributaryAreas ?? []) {
            const support = supports.get(loadArea.wallHandle);
            const metrics = supportMetrics.get(loadArea.wallHandle);
            if (!support || !metrics) {
                warnings.push(`Live load for support ${loadArea.wallHandle} was ignored because its support geometry was not found.`);
                continue;
            }
            // Wall-owned metering places live load on its tributary cell; otherwise it is lumped at the support.
            const cell = geometry.ownedLintelPlans ? new Polygon(loadArea.polygon) : undefined;
            contributions.push({
                kind: 'live-load',
                sourceHandle: support.geometry.handle,
                sourceTag: loadArea.wallTag ?? support.tag,
                ...(loadArea.lintelHandle ? { lintel: loadArea.lintelHandle } : {}),
                centroid: cell ? { x: cell.Cx(), y: cell.Cy() } : metrics.centroid,
                planArea: loadArea.area,
                ...(cell ? { gyrationRadiusSquared: (cell.Ix() + cell.Iy()) / Math.abs(cell.A()) } : {}),
                loadPerArea: options.liveLoadPerArea,
                weight: options.strategy.liveLoadWeight(loadArea.area, options.liveLoadPerArea),
                calculation: { formula: 'area_tributaria * carga_viva * participacion', factors: [
                    { name: 'area_tributaria', value: loadArea.area, dimension: 'area' },
                    { name: 'carga_viva', value: options.liveLoadPerArea, dimension: 'areaLoad' },
                    { name: 'participacion', value: options.strategy.liveLoadFactor, dimension: 'dimensionless' },
                ] },
            });
        }

        for (const lintel of geometry.lintels) {
            const metrics = polygonMetrics(lintel, warnings);
            if (!metrics) continue;
            const isSill = lintel.role === 'sill';
            const height = isSill ? requiredSillHeight(lintel.sourceHandle ?? lintel.geometry.handle, options, lintel.tag ?? undefined) : requiredLintelDepth(lintel.sourceHandle ?? lintel.geometry.handle, options.lintelDepths, lintel.tag ?? undefined);
            const kind = isSill ? 'sill' : 'lintel';
            const concreteWeight = resolveSpecificWeight(isSill ? options.specificWeights.masonry : options.specificWeights.concrete, kind, lintel);
            contributions.push({ ...volumeContribution(
                kind,
                lintel,
                metrics,
                metrics.area * height!,
                concreteWeight,
                [{ name: 'area_planta', value: metrics.area, dimension: 'area' }, { name: isSill ? 'altura_alfeizar' : 'altura_dintel', value: height!, dimension: 'length' }],
            ), planLength: lintel.planLength ?? maxWidth(toRing(lintel.geometry)) });
            if (isSill) coatingHosts.push({ element: lintel, kind: 'sill', ...metrics, planArea: metrics.area, faceLength: maxWidth(toRing(lintel.geometry)), faceHeight: height! });
            if (isSill && options.includePlaster !== false && options.plasterThickness > 0) {
                const length = maxWidth(toRing(lintel.geometry));
                contributions.push(volumeContribution('plaster', lintel, metrics, 2 * length * height! * options.plasterThickness,
                    resolveSpecificWeight(options.specificWeights.plaster, 'plaster', lintel), [
                        { name: 'longitud', value: length, dimension: 'length' }, { name: 'altura_alfeizar', value: height!, dimension: 'length' },
                        { name: 'caras', value: 2, dimension: 'dimensionless' }, { name: 'espesor', value: options.plasterThickness, dimension: 'length' },
                    ]));
            }
        }

        const regimeFor=slabRegimeResolver(options.slab,options.slabAssignments);
        for (const slab of geometry.slabs) {
            const metrics = polygonMetrics(slab, warnings);
            if (!metrics) continue;
            const slabRegime=regimeFor(slab.panelId??slabPanelId(slab.geometry.points));
            if (slabRegime.type === 'unidirectional') {
                contributions.push({
                    kind: 'slab',
                    sourceHandle: slab.owner?.handle ?? slab.geometry.handle,
                    sourceTag: slab.owner?.tag ?? slab.tag,
                    ...(slab.lintel ? { lintel: slab.lintel } : {}),
                    centroid: metrics.centroid,
                    planArea: metrics.area,
                    gyrationRadiusSquared: metrics.gyrationRadiusSquared,
                    loadPerArea: slabRegime.selfWeightPerArea,
                    weight: metrics.area * slabRegime.selfWeightPerArea,
                    calculation: { formula: 'area_losa * peso_por_area', factors: [
                        { name: 'area_losa', value: metrics.area, dimension: 'area' },
                        { name: 'peso_por_area', value: slabRegime.selfWeightPerArea, dimension: 'areaLoad' },
                    ] },
                });
            } else {
                const concreteWeight = resolveSpecificWeight(options.specificWeights.concrete, 'slab', slab);
                contributions.push(volumeContribution(
                    'slab',
                    slab,
                    metrics,
                    metrics.area * (slabRegime.thickness??options.slab.thickness),
                    concreteWeight,
                    [{ name: 'area_losa', value: metrics.area, dimension: 'area' }, { name: 'espesor', value: slabRegime.thickness??options.slab.thickness, dimension: 'length' }],
                ));
            }
        }

        for (const frame of geometry.frames ?? []) contributions.push(frameContribution(frame, options));

        if (options.openings) contributions.push(...openingContributions(geometry, options, contributions, warnings));

        contributions.push(...areaWeightContributions({ ...geometry, ...sillHeightFields(options) }, (options.areaWeights ?? []).filter(item => item.enabled !== false)));
        contributions.push(...wallCoatingContributions(coatingHosts, coatingsOnThisStorey(options.wallCoatings ?? [], options.present)));
        contributions.push(...stairContributions(geometry, options.stairs ?? [], options.strategy.liveLoadFactor),
            ...stairContributions(geometry, options.stairsAbove ?? [], options.strategy.liveLoadFactor, 'below'));
        const totalWeight = contributions.reduce((sum, item) => sum + item.weight, 0);
        if (!(totalWeight > 0)) throw new Error('The floor total weight must be greater than zero.');
        return {strategy:options.strategy.kind,liveLoadFactor:options.strategy.liveLoadFactor,totalWeight,contributions,warnings};

    }
}

/**
 * A frame member's own weight, A·length·γ: a column over the storey height, a beam over its plan length, a brace over
 * its length in the storey (the diagonal of its plan length and the storey height).
 */
function frameContribution(frame: TaggedFloorGeometry, options: FloorMassCalculationOptions): FloorMassContribution {
    const member = options.frameMembers?.[frame.geometry.handle];
    if (!member) throw new Error(`Pórtico ${frame.tag ?? frame.geometry.handle}: falta su sección o su material.`);
    const ring = toRing(frame.geometry), polygon = new Polygon(ring), area = polygon.A(), plan = maxWidth(ring), height = options.strategy.verticalElementHeight;
    const length = frame.category === 'frame-column' ? height : frame.category === 'brace' ? Math.hypot(plan, height) : plan;
    const volume = member.sectionArea * length;
    return { kind: 'frame', sourceHandle: frame.geometry.handle, sourceTag: frame.tag, centroid: { x: polygon.Cx(), y: polygon.Cy() },
        gyrationRadiusSquared: (polygon.Ix() + polygon.Iy()) / area, planArea: area, planLength: plan, volume, specificWeight: member.specificWeight, weight: volume * member.specificWeight,
        calculation: { formula: 'area_seccion * longitud * peso_especifico', factors: [{ name: 'area_seccion', value: member.sectionArea, dimension: 'area' },
            { name: 'longitud', value: length, dimension: 'length' }, { name: 'peso_especifico', value: member.specificWeight, dimension: 'volumetricWeight' }] } };
}

/** A coating's faces on this storey: a wall that does not reach it has none here, and that is no missing wall. */
function coatingsOnThisStorey(items: readonly WallCoatingItem[], present: ((key: string) => boolean) | undefined): readonly WallCoatingItem[] {
    if (!present) return items;
    const here = <T extends { handle: string }>(faces: readonly T[]) => faces.filter((face) => present(face.handle));
    return items.map((item) => ({ ...item, ...(item.faceSelections ? { faceSelections: here(item.faceSelections) } : {}), ...(item.faceExclusions ? { faceExclusions: here(item.faceExclusions) } : {}) }));
}

/** What stands on this storey: an object present here, and what hangs from one (a lintel half from its wall). */
function onThisStorey(geometry: FloorMassGeometry, present: (key: string) => boolean): FloorMassGeometry {
    const here = (item: TaggedFloorGeometry) => present(item.sourceHandle ?? item.geometry.handle);
    return { ...geometry, walls: geometry.walls.filter(here), lintels: geometry.lintels.filter((item) => here(item) && (!item.owner || present(item.owner.handle))),
        slabs: geometry.slabs.filter((slab) => present(slab.panelId ?? slab.geometry.handle)),
        ...(geometry.frames ? { frames: geometry.frames.filter(here) } : {}),
        ...(geometry.tributaryAreas ? { tributaryAreas: geometry.tributaryAreas.filter((cell) => !cell.panelId || present(cell.panelId)) } : {}) };
}

const inRing = (ring: readonly { x: number; y: number }[], point: { x: number; y: number }) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside; }
    return inside;
};

/**
 * What openings remove, negative, at their own centre and charged to who carries that material: a wall loses the
 * masonry of its hole; a slab its weight and live load per area over the hole, from the cell the hole stands in.
 */
function openingContributions(geometry: FloorMassGeometry, options: FloorMassCalculationOptions, existing: readonly FloorMassContribution[], warnings: string[]): FloorMassContribution[] {
    const result: FloorMassContribution[] = [];
    const removed = (center: { x: number; y: number }, owner: { handle: string; tag: string | null }, area: number, weight: number, name: string, formula: FloorMassContribution['calculation']): FloorMassContribution =>
        ({ kind: 'opening', itemName: name, sourceHandle: owner.handle, sourceTag: owner.tag, centroid: center, planArea: area, weight: -weight, ...(formula ? { calculation: formula } : {}) });
    for (const opening of options.openings!.walls) {
        const wall = geometry.walls.find((item) => item.geometry.handle === opening.handle);
        if (!wall) continue;
        const thickness = minWidth(toRing(wall.geometry)), gamma = resolveSpecificWeight(options.specificWeights.masonry, 'wall', wall), volume = opening.width * opening.height * thickness;
        result.push(removed(opening.center, { handle: wall.geometry.handle, tag: wall.tag }, opening.width * thickness, volume * gamma, 'Vano', { formula: 'ancho * alto * espesor * peso_especifico', factors: [{ name: 'ancho', value: opening.width, dimension: 'length' }, { name: 'alto', value: opening.height, dimension: 'length' }, { name: 'espesor', value: thickness, dimension: 'length' }, { name: 'peso_especifico', value: gamma, dimension: 'volumetricWeight' }] }));
    }
    for (const opening of options.openings!.slabs) {
        const cell = geometry.slabs.find((slab) => inRing(toRing(slab.geometry), opening.center));
        if (!cell) { warnings.push('Una abertura de losa no cae en ningún paño: no se descontó.'); continue; }
        const metrics = polygonMetrics(cell, []), owner = cell.owner ?? { handle: cell.geometry.handle, tag: cell.tag }, area = opening.width * opening.length;
        for (const kind of ['slab', 'live-load'] as const) {
            const source = metrics && existing.find((item) => item.kind === kind && Math.abs(item.planArea - metrics.area) < 1e-9 && Math.hypot(item.centroid.x - metrics.centroid.x, item.centroid.y - metrics.centroid.y) < 1e-9);
            if (source) result.push(removed(opening.center, owner, area, source.weight / source.planArea * area, kind === 'slab' ? 'Abertura de losa' : 'Abertura, carga viva', undefined));
        }
    }
    return result;
}

interface PolygonMetrics {
    area: number;
    gyrationRadiusSquared:number;
    centroid: { x: number; y: number };
}

function polygonMetrics(element: TaggedFloorGeometry, warnings: string[]): PolygonMetrics | undefined {
    const ring = toRing(element.geometry);
    if (!element.geometry.closed || ring.length < 3) {
        warnings.push(`Geometry ${element.geometry.handle} was ignored because it is not a closed polygon.`);
        return undefined;
    }
    const polygon = new Polygon(ring);
    const area = polygon.A();
    if (!(area > 0)) {
        warnings.push(`Geometry ${element.geometry.handle} was ignored because its area is zero.`);
        return undefined;
    }
    return { area, gyrationRadiusSquared:(polygon.Ix()+polygon.Iy())/area, centroid: { x: polygon.Cx(), y: polygon.Cy() } };
}

function volumeContribution(
    kind: FloorMassElementKind,
    element: TaggedFloorGeometry,
    metrics: PolygonMetrics,
    volume: number,
    specificWeight: number,
    geometryFactors: NonNullable<FloorMassContribution['calculation']>['factors'],
): FloorMassContribution {
    return {
        kind,
        sourceHandle: element.owner?.handle ?? element.geometry.handle,
        sourceTag: element.owner?.tag ?? element.tag,
        ...(element.lintel ? { lintel: element.lintel } : {}),
        centroid: metrics.centroid,
        gyrationRadiusSquared:metrics.gyrationRadiusSquared,
        planArea: metrics.area,
        volume,
        specificWeight,
        weight: volume * specificWeight,
        calculation: {
            formula: [...geometryFactors.map(factor => factor.name), 'peso_especifico'].join(' * '),
            factors: [...geometryFactors, { name: 'peso_especifico', value: specificWeight, dimension: 'volumetricWeight' }],
        },
    };
}

function resolveSpecificWeight(
    value: SpecificWeight,
    kind: FloorMassElementKind,
    element: TaggedFloorGeometry,
): number {
    const resolved = typeof value === 'function'
        ? value({ kind, geometry: element.geometry, tag: element.tag })
        : value;
    assertPositive(resolved, `specific weight for ${kind}`);
    return resolved;
}

function validateOptions(options: FloorMassCalculationOptions): void {
    assertNonNegative(options.liveLoadPerArea, 'liveLoadPerArea');
    assertNonNegative(options.plasterThickness, 'plasterThickness');
    assertPositive(options.slab.thickness, 'slab.thickness');
    if (options.slab.type === 'unidirectional') {
        assertPositive(options.slab.selfWeightPerArea, 'slab.selfWeightPerArea');
    }
}

function assertPositive(value: number, name: string): void {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a finite positive number.`);
}

function assertNonNegative(value: number, name: string): void {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a finite non-negative number.`);
}
