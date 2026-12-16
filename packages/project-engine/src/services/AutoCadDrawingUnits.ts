import type {ProjectBuilding} from '../shared/contracts.js';
type DrawingUnit=NonNullable<ProjectBuilding['drawingLengthUnit']>;
/** INSUNITS is metadata; unitless or unsupported values must never imply metres. */
const UNITS:Readonly<Record<number,DrawingUnit>>={1:'in',2:'ft',4:'mm',5:'cm',6:'m'};
export function autoCadDrawingUnit(code:number):DrawingUnit|undefined {
 return UNITS[code];
}
/** The INSUNITS code of a unit, to give a new drawing the unit of the project's. */
export function autoCadInsunits(unit:DrawingUnit):number {
 return Number(Object.entries(UNITS).find(([,value])=>value===unit)![0]);
}
