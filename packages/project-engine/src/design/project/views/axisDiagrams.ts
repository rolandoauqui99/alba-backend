import type { Point } from '@app-alba/editor-core';
import type { AnalysisFrameGeometry, AnalyticalBarKind, EngineSummary } from '../../../shared/contracts.js';
import { diagramAxis, planeComponent, type FrameComponent, type StationValues } from '../editor/ResultSceneAdapter.js';
import { quantile, READABLE_SHARE } from '../editor/quantile.js';
import type { ProjectView } from './projectViews.js';

/** The force a diagram of an elevation shows: axial, or the shear or the moment in the plane of the bars. */
export type AxisQuantity = 'n' | 'v' | 'm';
/** A run of the diagram of one sign, as a closed outline in the elevation (u along the axis, z up). */
export interface DiagramPart { outline: readonly Point[]; positive: boolean }
/** A value written by the diagram: where, and how much. */
export interface DiagramValue { at: Point; value: number }
export interface AxisDiagram { frameId: string; parts: readonly DiagramPart[]; values: readonly DiagramValue[] }

const EPSILON = 1e-6;
/** A value under this share of the largest on the axis is not written: zeros at the ends of a lintel say nothing. */
const WRITTEN = 0.02;
/** Rigid arms tie a wall to what frames into it: forces of no member of the building. */
const SHOWN = (kind: AnalyticalBarKind | undefined) => kind !== 'arm' && kind !== 'frame-link';

/** A diagram's offsets from its bar at its stations, as the outlines of each run of one sign, split where it crosses zero. */
function parts(base: readonly Point[], offsets: readonly Point[], values: readonly number[]): DiagramPart[] {
  const runs: { base: Point[]; tip: Point[]; positive: boolean }[] = [];
  const add = (b: Point, t: Point, positive: boolean) => {
    let run = runs[runs.length - 1];
    if (!run || run.positive !== positive) { run = { base: [], tip: [], positive }; runs.push(run); }
    run.base.push(b); run.tip.push(t);
  };
  values.forEach((value, i) => {
    if (i > 0) {
      const before = values[i - 1]!;
      if (before * value < 0) {
        // Where it crosses zero both runs meet, on the bar.
        const t = before / (before - value), b = { x: base[i - 1]!.x + (base[i]!.x - base[i - 1]!.x) * t, y: base[i - 1]!.y + (base[i]!.y - base[i - 1]!.y) * t };
        add(b, b, before > 0); add(b, b, value > 0);
      }
    }
    add(base[i]!, { x: base[i]!.x + offsets[i]!.x, y: base[i]!.y + offsets[i]!.y }, value >= 0);
  });
  return runs.filter((run) => run.base.length > 1).map((run) => ({ outline: [...run.base, ...[...run.tip].reverse()], positive: run.positive }));
}

/** The axis an elevation runs along, in plan. */
export function cutAxis(cut: NonNullable<ProjectView['cut']>): Point {
  const length = Math.hypot(cut.b.x - cut.a.x, cut.b.y - cut.a.y);
  return { x: (cut.b.x - cut.a.x) / length, y: (cut.b.y - cut.a.y) / length };
}

/**
 * The components of a bar each force of an elevation reads: the axial, and the shear and the moment in the plane it
 * works in seen from the elevation, along the axis for a vertical bar, vertical for a horizontal one.
 */
export function memberComponents(frame: AnalysisFrameGeometry, axis: Point): Readonly<Record<AxisQuantity, FrameComponent>> {
  const vertical = Math.hypot(frame.end.x - frame.start.x, frame.end.y - frame.start.y) < EPSILON, plane = vertical ? [axis.x, axis.y, 0] as const : [0, 0, 1] as const;
  return { n: 'p', v: planeComponent('v', frame, plane), m: planeComponent('m', frame, plane) };
}

/** A bar's stations in order along it, by the bar they belong to. */
export function stationsByFrame(stations: readonly StationValues[]): Map<string, StationValues[]> {
  const byFrame = new Map<string, StationValues[]>();
  for (const row of stations) byFrame.set(row.frameId, [...byFrame.get(row.frameId) ?? [], row]);
  for (const rows of byFrame.values()) rows.sort((p, q) => p.station - q.station);
  return byFrame;
}

/**
 * The diagrams of the bars on an elevation's axis, as ETABS draws them: each in the plane of the elevation, to one
 * scale (most reach `size`), coloured by sign, its values at its ends and at its largest. A bar off the axis, or whose
 * diagram stands out of the plane, has none.
 */
export function axisDiagrams(engine: EngineSummary, stations: readonly StationValues[], kinds: ReadonlyMap<string, AnalyticalBarKind>, cut: NonNullable<ProjectView['cut']>, quantity: AxisQuantity, size: number): AxisDiagram[] {
  const { a, depth } = cut, axis = cutAxis(cut), normal = { x: -axis.y, y: axis.x };
  const along = (p: Point) => (p.x - a.x) * axis.x + (p.y - a.y) * axis.y, across = (p: Point) => (p.x - a.x) * normal.x + (p.y - a.y) * normal.y;
  const inBand = (p: Point) => { const d = across(p); return d > -EPSILON && d <= depth + EPSILON; };
  const byFrame = stationsByFrame(stations);
  const bars = (engine.frames ?? []).flatMap((frame) => {
    const rows = byFrame.get(frame.id);
    if (!rows || !SHOWN(kinds.get(frame.id)) || !inBand(frame.start) || !inBand(frame.end)) return [];
    const component = memberComponents(frame, axis)[quantity];
    const towards = diagramAxis(component, frame), du = towards[0] * axis.x + towards[1] * axis.y, dz = towards[2], reach = Math.hypot(du, dz);
    if (reach < 0.5) return [];
    const span = Math.hypot(frame.end.x - frame.start.x, frame.end.y - frame.start.y, frame.end.z - frame.start.z) || 1;
    const ordered = rows, start = { x: along(frame.start), y: frame.start.z }, end = { x: along(frame.end), y: frame.end.z };
    const base = ordered.map((row) => { const t = row.station / span; return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }; });
    return [{ frameId: frame.id, base, values: ordered.map((row) => row[component]), direction: { x: du / reach, y: dz / reach } }];
  });
  const largest = quantile(bars.flatMap((bar) => bar.values.map(Math.abs)), READABLE_SHARE);
  if (!(largest > 0)) return [];
  return bars.map(({ frameId, base, values, direction }) => {
    const offsets = values.map((value) => ({ x: direction.x * value / largest * size, y: direction.y * value / largest * size }));
    const tip = (i: number) => ({ x: base[i]!.x + offsets[i]!.x, y: base[i]!.y + offsets[i]!.y });
    // The ends, and the largest between them when the engine gave more stations than the ends.
    const peak = values.reduce((best, value, i) => Math.abs(value) > Math.abs(values[best]!) ? i : best, 0);
    const shown = [...new Set([0, values.length - 1, peak])].filter((i) => Math.abs(values[i]!) >= WRITTEN * largest);
    return { frameId, parts: parts(base, offsets, values), values: shown.map((i) => ({ at: tip(i), value: values[i]! })) };
  });
}
