import { units, type UnitFor } from "@app-alba/engineering-units";
import {
  validateCatalog,
  type ReinforcementCatalog,
} from "@rolandoauqui99/masonry-design";
import type { DesignUnitContext } from "./RneDesignParameters.js";
import { PERU_REBAR_REFERENCE } from "./PeruRebarReference.js";
export { PERU_REBAR_REFERENCE } from "./PeruRebarReference.js";
export type PeruBarSize =
  (typeof PERU_REBAR_REFERENCE.sizes)[number]["id"] | '1/4"';
export interface PeruCatalogSelection {
  readonly available?: readonly PeruBarSize[];
  readonly longitudinal?: readonly PeruBarSize[];
  readonly transverse?: readonly PeruBarSize[];
  /** Explicit supplier confirmation: quarter-inch is not assumed equivalent to 6 mm or part of the referenced corrugated product table. */ readonly confirmedQuarterInch?: {
    readonly diameterMm: number;
    readonly areaMm2: number;
  };
}
/** Integration factory only. The core catalog remains unit- and country-independent. */
export function peruReinforcementCatalog(
  context: DesignUnitContext,
  selection: PeruCatalogSelection = {},
): ReinforcementCatalog {
  if (!context) throw new TypeError("Explicit catalog unit context required");
  units.convert(1, context.force, "N");
  const L = units.convert(1, "mm", context.length);
  const known: readonly PeruBarSize[] = [
    ...PERU_REBAR_REFERENCE.sizes.map((s) => s.id),
    '1/4"',
  ];
  for (const list of [
    selection.available,
    selection.longitudinal,
    selection.transverse,
  ])
    if (list?.some((id) => !known.includes(id)))
      throw new Error("Unknown commercial bar size");
  const available =
      selection.available ?? PERU_REBAR_REFERENCE.sizes.map((s) => s.id),
    longitudinal = selection.longitudinal ?? [
      "8 mm",
      '3/8"',
      "12 mm",
      '1/2"',
      '5/8"',
      '3/4"',
      '1"',
    ],
    transverse = selection.transverse ?? ["6 mm", '1/4"', "8 mm", '3/8"'];
  if (available.includes('1/4"') && !selection.confirmedQuarterInch)
    throw new Error(
      "Confirm the quarter-inch supplier diameter, area and steel product before enabling it",
    );
  const quarter = selection.confirmedQuarterInch ?? {
      diameterMm: 6.35,
      areaMm2: (Math.PI * 6.35 ** 2) / 4,
    },
    sizes = [
      ...PERU_REBAR_REFERENCE.sizes,
      { id: '1/4"' as const, ...quarter },
    ];
  const catalog: ReinforcementCatalog = {
    id: "PE-COMERCIAL-EDITABLE",
    revision: PERU_REBAR_REFERENCE.revision,
    bars: sizes.map((s) => ({
      id: s.id,
      diameter: s.diameterMm * L,
      area: s.areaMm2 * L ** 2,
      longitudinal: longitudinal.includes(s.id),
      transverse: transverse.includes(s.id),
      available: available.includes(s.id),
      preference: 0,
    })),
  };
  validateCatalog(catalog);
  return catalog;
}
/** A nominal designation is displayed only if it agrees with the actual numeric diameter. */
export function peruBarDesignation(
  id: string,
  diameter: number,
  lengthUnit: UnitFor<"length">,
): string | undefined {
  const reference = PERU_REBAR_REFERENCE.sizes.find((s) => s.id === id),
    nominal = reference?.diameterMm ?? (id === '1/4"' ? 6.35 : undefined);
  if (nominal === undefined) return undefined;
  const mm = units.convert(diameter, lengthUnit, "mm");
  return Math.abs(mm - nominal) <= 1e-9 * Math.max(mm, nominal)
    ? id
    : undefined;
}
