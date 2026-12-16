import type { UnitFor } from "@app-alba/engineering-units";
/** AutoCAD INSUNITS is metadata, not a conversion of existing DWG coordinates. Unitless and unsupported drawings are rejected. */
export function drawingLengthUnit(insunits: number): UnitFor<"length"> {
  const supported: Readonly<Record<number, UnitFor<"length">>> = {
    1: "in",
    2: "ft",
    4: "mm",
    5: "cm",
    6: "m",
  };
  const unit = supported[insunits];
  if (!Number.isInteger(insunits) || !unit)
    throw new RangeError(
      "DWG INSUNITS must declare a supported length unit; no unit can be inferred",
    );
  return unit;
}
/** Caller supplies the native reader, e.g. () => session.doc.call<number>('GetVariable','INSUNITS'). */
export async function readDrawingLengthUnit(
  readInsunits: () => Promise<number>,
): Promise<UnitFor<"length">> {
  return drawingLengthUnit(await readInsunits());
}
