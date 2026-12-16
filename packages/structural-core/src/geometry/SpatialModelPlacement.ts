import type { SpatialStructuralModel, WideColumnSection } from '../domain/types.js';
import { ModelCoordinatePlacement, type ModelPlacementOptions } from './ModelCoordinatePlacement.js';
export type { ModelOrigin } from './ModelCoordinatePlacement.js';

export interface SpatialModelPlacementOptions extends ModelPlacementOptions {}

/** Translate the full analytical model consistently, without changing dimensions or stiffness. */
export function placeSpatialModel(model: SpatialStructuralModel, options: SpatialModelPlacementOptions) {
  // The walls place the model; a building of frames alone, its frame nodes.
  const centers = model.nodes.filter(node => node.role === 'wall-center' || node.role === 'shell');
  const walls = centers.length ? centers : model.nodes.filter(node => node.role === 'frame');
  if (!walls.length) throw new Error('Model placement requires wall or frame nodes.');
  const placement = new ModelCoordinatePlacement({
    x: Math.min(...walls.map(node => node.x)), y: Math.min(...walls.map(node => node.y)), z: model.baseElevation,
  }, options);
  const { translation } = placement;
  const point = (value: { x: number; y: number }) => placement.point2(value);
  const sections = new Map<WideColumnSection, WideColumnSection>();
  const placed: SpatialStructuralModel = {
    ...model,
    baseElevation: model.baseElevation + translation.z,
    nodes: model.nodes.map(node => ({ ...node, ...point(node), z: node.z + translation.z })),
    wallPiers: model.wallPiers.map(pier => {
      let section = sections.get(pier.section);
      if (!section) {
        const shift = pier.direction === 'x' ? translation.x : translation.y;
        section = { ...pier.section, centroid: point(pier.section.centroid),
          axisMinimum: pier.section.axisMinimum + shift, axisMaximum: pier.section.axisMaximum + shift };
        sections.set(pier.section, section);
      }
      return { ...pier, section };
    }),
    rigidArms: model.rigidArms.map(arm => ({ ...arm, center: point(arm.center), face: point(arm.face) })),
    ...(model.shells ? { shells: { ...model.shells, cuts: model.shells.cuts.map(cut => ({ ...cut, centroid: { ...point(cut.centroid), z: cut.centroid.z + translation.z } })) } } : {}),
    ...(model.sillFrames ? { sillFrames: model.sillFrames.map(frame => ({ ...frame,
      ...(frame.wallSection ? { wallSection: { ...frame.wallSection, centroid: point(frame.wallSection.centroid),
        axisMinimum: frame.wallSection.axisMinimum + (frame.direction === 'x' ? translation.x : translation.y),
        axisMaximum: frame.wallSection.axisMaximum + (frame.direction === 'x' ? translation.x : translation.y) } } : {}) })) } : {}),
  };
  return { model: placed, ...placement.record() };
}
