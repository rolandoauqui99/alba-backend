import type { ResultCurve, ScenePoint, SolidEntity } from './sceneTypes.js';
import type { EngineCaseSummary, EngineSummary, AnalysisFrameGeometry } from '../../../shared/contracts.js';
import type { ModalShape } from '@app-alba/structural-core/domain/ModalShape';
import type { FrameStation } from '@app-alba/structural-core/domain/DetailedAnalysisResults';
import { internalForceBoundsAt, internalForcesAt } from '@app-alba/structural-core/results/ElementForces';
import { quantile, READABLE_SHARE } from './quantile.js';
import { unsignedCase } from '../seismicCases.js';
/** The colour of a diagram, apart from the colours of the bars it is drawn on. */
const DIAGRAM_COLOR = '#e8590c';
export type FrameComponent = 'p' | 'v2' | 'v3' | 't' | 'm2' | 'm3';
/** A component by its local axis; or the shear and the moment in the plane each bar works in, whichever axes they are. */
export type FrameQuantity = FrameComponent | 'v' | 'm';
/** What a diagram reads of a station: where along which bar, of which step, and its forces. */
export type StationValues = Pick<FrameStation, 'frameId' | 'element' | 'stepType' | 'step' | 'station' | FrameComponent>;
type Vector = readonly [number, number, number];

/**
 * The stations of a case: the engine's own where it gives them; otherwise both ends of each bar from its end forces,
 * which is exact, nothing loading the bars along them. A modal case gives the largest each force reaches there.
 */
export function frameStations(engine: EngineSummary, loadCase: EngineCaseSummary): readonly StationValues[] {
    if (loadCase.details?.frameStations.length) return loadCase.details.frameStations;
    const frames = new Map((engine.frames ?? []).map(f => [f.id, f])), at = unsignedCase(loadCase) ? internalForceBoundsAt : internalForcesAt;
    return (loadCase.elementForces ?? []).flatMap(end => {
        const f = frames.get(end.elementId);
        if (!f) return [];
        const length = Math.hypot(f.end.x - f.start.x, f.end.y - f.start.y, f.end.z - f.start.z);
        return [0, 1].map(fraction => { const [p, v2, v3, t, m2, m3] = at(end, fraction); return { frameId: f.id, element: f.id, stepType: '', step: 0, station: fraction * length, p, v2, v3, t, m2, m3 }; });
    });
}

/**
 * The component a diagram of the shear or the moment in a bar's own plane reads: the one whose diagram lies in that
 * plane, along the wall for a pier, vertical for a beam. The moment in a plane is about the other axis of the section.
 */
export function planeComponent(quantity: FrameQuantity, frame: { local2: Vector; local3: Vector }, plane: Vector): FrameComponent {
    if (quantity !== 'v' && quantity !== 'm') return quantity;
    const dot = (a: Vector) => Math.abs(a[0] * plane[0] + a[1] * plane[1] + a[2] * plane[2]), onTwo = dot(frame.local2) >= dot(frame.local3);
    return quantity === 'v' ? (onTwo ? 'v2' : 'v3') : (onTwo ? 'm3' : 'm2');
}
/** The diagram of a component lies along the axis of its force: local 2 for V2 and M3, local 3 for V3 and M2. */
export const diagramAxis = (component: FrameComponent, frame: { local2: Vector; local3: Vector }) => component === 'm2' || component === 'v3' ? frame.local3 : frame.local2;

/**
 * Preserve step groups and duplicate stations (discontinuities) from the selected solved case. The plane of a pier is
 * along its wall, given by the direction of the wall; every other bar works in the vertical plane.
 */
export function frameResultCurves(engine: EngineSummary, stations: readonly StationValues[], quantity: FrameQuantity, amplification: number, wallDirection: (frameId: string) => 'x' | 'y' | undefined = () => undefined): ResultCurve[] {
    const frames = new Map((engine.frames ?? []).map(f => [f.id, f])), groups = new Map<string, StationValues[]>();
    const componentOf = (id: string) => { const f = frames.get(id)!, direction = wallDirection(id); return planeComponent(quantity, f, direction === 'x' ? [1, 0, 0] : direction === 'y' ? [0, 1, 0] : [0, 0, 1]); };
    for (const row of stations) {
        if (!frames.has(row.frameId))
            continue;
        const key = JSON.stringify([row.frameId, row.element, row.stepType, row.step]);
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    // The diagrams to a scale most of them read at: a few walls far stronger than the rest stand out of it.
    const max = quantile(stations.filter(r => frames.has(r.frameId)).map(r => Math.abs(r[componentOf(r.frameId)])), READABLE_SHARE);
    if (!max)
        return [];
    const extent = Math.max(0, ...[...frames.values()].map(f => Math.hypot(f.end.x - f.start.x, f.end.y - f.start.y, f.end.z - f.start.z)));
    return [...groups].map(([id, rows]) => {
        const f = frames.get(rows[0]!.frameId)!, length = Math.hypot(f.end.x - f.start.x, f.end.y - f.start.y, f.end.z - f.start.z);
        const component = componentOf(f.id), axis = diagramAxis(component, f);
        const ordered = [...rows].sort((a, b) => a.station - b.station);
        const baseline = ordered.map(r => { const t = r.station / length; return { x: f.start.x + (f.end.x - f.start.x) * t, y: f.start.y + (f.end.y - f.start.y) * t, z: f.start.z + (f.end.z - f.start.z) * t }; });
        const points = baseline.map((p, i) => { const offset = ordered[i]![component] / max * extent * .2 * amplification; return { x: p.x + axis[0] * offset, y: p.y + axis[1] * offset, z: p.z + axis[2] * offset }; });
        return { id, levelId: f.levelId, entityId: f.levelId + '/' + f.wallId, points, baseline, values: ordered.map(r => r[component]), color: DIAGRAM_COLOR };
    });
}
export function modalCase(mode: ModalShape): EngineCaseSummary { return { caseId: 'Modo ' + mode.mode, converged: true, equilibriumError: 0, levels: mode.levels, wallActions: [], drifts: [] }; }
/** Relative drift values are already recovered by the solver; graphic lengths alone are normalized. */
export function driftResultCurves(engine: EngineSummary, loadCase: EngineCaseSummary, direction: 'x' | 'y', amplification: number): ResultCurve[] {
    const rows = loadCase.drifts, max = Math.max(0, ...rows.map(r => Math.abs(direction === 'x' ? r.driftX : r.driftY)));
    if (!max)
        return [];
    return rows.flatMap(r => { const f = engine.frames?.find(f => f.wallId === r.wallId && f.levelId === r.levelId); if (!f)
        return []; const value = direction === 'x' ? r.driftX : r.driftY, offset = value / max * (r.height * .2) * amplification; return [{ id: 'drift/' + r.levelId + '/' + r.wallId, entityId: r.levelId + '/' + r.wallId, levelId: r.levelId, baseline: [f.start, f.end], points: [f.start, { ...f.end, x: f.end.x + (direction === 'x' ? offset : 0), y: f.end.y + (direction === 'y' ? offset : 0) }], values: [0, value], color: '#28649a' }]; });
}
