import type { DocumentRef, ElementRef, RevitClient } from 'revit-ts';

/** The template the beam is made from, among Revit's own family templates. */
const TEMPLATE = 'Metric Structural Framing - Beams and Braces.rft';
const METRES = 'autodesk.unit.unit:meters-1.0.1', LENGTH = 'autodesk.spec.aec:length-2.0.0';
/** Its first section, metres: any other comes from a copy of its type. */
const FIRST = { width: 0.25, depth: 0.4 };
const PARALLEL = 0.999;

type Plane = Awaited<ReturnType<RevitClient['geometry']['datums']>>['referencePlanes'][number];
/** The planes of a template along one axis: the one through its middle, and those that bound it on either side. */
function across(planes: readonly Plane[], axis: 'x' | 'y' | 'z') {
  const along = planes.filter((p) => Math.abs(p.normal[axis]) > PARALLEL).sort((a, b) => a.origin[axis] - b.origin[axis]);
  const centre = [...along].sort((a, b) => Math.abs(a.origin[axis]) - Math.abs(b.origin[axis]))[0];
  const sides = along.filter((p) => p !== centre);
  return { centre, low: sides[0], high: sides.at(-1) };
}

/**
 * A beam family of rectangular concrete section, made with the family editor's primitives of revit-ts and saved to a
 * file. The section fills the template's own planes, those Revit justifies a beam by: its ends locked to the planes at
 * either end of the length, its sides and top and bottom to the planes across and above and below its middle, kept equal
 * about them, and their distances labelled with the two type parameters named. The template is read by its geometry.
 */
export async function makeBeamFamily(revit: RevitClient, path: string, widthParameter: string, depthParameter: string): Promise<void> {
  const family = await revit.families.create(TEMPLATE);
  try {
    const [datums, views] = await Promise.all([revit.geometry.datums(family), revit.views.describe(family)]);
    const length = across(datums.referencePlanes, 'x'), side = across(datums.referencePlanes, 'y'), height = across(datums.referencePlanes, 'z');
    const plan = views.find((v) => !v.isTemplate && /Plan/.test(v.viewType)), elevation = views.find((v) => !v.isTemplate && v.viewType === 'Elevation' && Math.abs(v.direction.x) > PARALLEL);
    const [left, right, south, north, bottom, top] = [length.low, length.high, side.low, side.high, height.low, height.high];
    if (!left || !right || !south || !north || !bottom || !top || !side.centre || !height.centre || !plan || !elevation)
      throw new Error(`La plantilla «${TEMPLATE}» no tiene los planos o las vistas de una viga.`);
    // A form the template brings would be a second solid.
    const forms = (await revit.elements.query({ document: family, category: 'OST_StructuralFraming' })).items;
    if (forms.length) await revit.elements.delete(family, forms.map((form) => form.ref));
    const x0 = left.origin.x, x1 = right.origin.x, y0 = south.origin.y, y1 = north.origin.y, z0 = bottom.origin.z, z1 = top.origin.z;
    const built = await revit.transactions.execute({ document: family, name: 'Sección', operations: [
      { type: 'family.type.create', data: { name: `${FIRST.width * 1000} x ${FIRST.depth * 1000}` } },
      { type: 'family.parameter.add', data: { name: widthParameter, spec: LENGTH, instance: false } },
      { type: 'family.parameter.add', data: { name: depthParameter, spec: LENGTH, instance: false } },
      { type: 'family.extrusion.create', key: 'section', data: {
        profile: [[{ x: x0, y: y0, z: z1 }, { x: x0, y: y1, z: z1 }, { x: x0, y: y1, z: z0 }, { x: x0, y: y0, z: z0 }]],
        plane: { origin: { x: x0, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } }, start: 0, end: x1 - x0,
      } },
    ] });
    const section = (built.results.find((result) => result.key === 'section')?.result as { ref: ElementRef }).ref;
    const faces = await revit.geometry.faces(family, section);
    const face = (x: number, y: number, z: number) => {
      const found = faces.find((f) => f.normal.x * x + f.normal.y * y + f.normal.z * z > PARALLEL);
      if (!found) throw new Error('La sección de la viga no tiene las caras esperadas.');
      return { stable: found.reference };
    };
    const at = (plane: Plane) => ({ element: plane.element.ref }), inPlan = plan.element.ref, inElevation = elevation.element.ref;
    const span = { y: (y1 - y0) / 2, z: (z1 - z0) / 2 };
    await revit.transactions.execute({ document: family, name: 'Restricciones', operations: [
      { type: 'family.alignment.create', data: { view: inPlan, reference: at(left), target: face(-1, 0, 0) } },
      { type: 'family.alignment.create', data: { view: inPlan, reference: at(right), target: face(1, 0, 0) } },
      { type: 'family.alignment.create', data: { view: inElevation, reference: at(south), target: face(0, -1, 0) } },
      { type: 'family.alignment.create', data: { view: inElevation, reference: at(north), target: face(0, 1, 0) } },
      { type: 'family.alignment.create', data: { view: inElevation, reference: at(bottom), target: face(0, 0, -1) } },
      { type: 'family.alignment.create', data: { view: inElevation, reference: at(top), target: face(0, 0, 1) } },
      { type: 'family.dimension.create', data: { view: inElevation, line: { start: { x: x0, y: y0, z: z1 + span.z }, end: { x: x0, y: y1, z: z1 + span.z } }, references: [at(south), at(side.centre), at(north)], equal: true } },
      { type: 'family.dimension.create', data: { view: inElevation, line: { start: { x: x0, y: y0, z: z1 + 2 * span.z }, end: { x: x0, y: y1, z: z1 + 2 * span.z } }, references: [at(south), at(north)], label: widthParameter } },
      { type: 'family.dimension.create', data: { view: inElevation, line: { start: { x: x0, y: y1 + span.y, z: z0 }, end: { x: x0, y: y1 + span.y, z: z1 } }, references: [at(bottom), at(height.centre), at(top)], equal: true } },
      { type: 'family.dimension.create', data: { view: inElevation, line: { start: { x: x0, y: y1 + 2 * span.y, z: z0 }, end: { x: x0, y: y1 + 2 * span.y, z: z1 } }, references: [at(bottom), at(top)], label: depthParameter } },
      { type: 'family.parameter.set', data: { name: widthParameter, value: { storage: 'double', value: FIRST.width, unit: METRES } } },
      { type: 'family.parameter.set', data: { name: depthParameter, value: { storage: 'double', value: FIRST.depth, unit: METRES } } },
    ] });
    await revit.documents.saveAs(family, path);
  } finally { await revit.documents.close(family as DocumentRef, true); }
}
