import type { VerificationCheck } from '@rolandoauqui99/masonry-design';

/** What each verification of the design engine checks, in Spanish, by the start of its id. Longest prefix first. */
const LABELS: readonly (readonly [string, string])[] = [
  ['column.area', 'Área de la sección: corte-fricción, 15 t y núcleo'],
  ['column.steel', 'Refuerzo vertical: corte-fricción más tracción'],
  ['column.minimum', 'Refuerzo vertical mínimo'],
  ['column.compression', 'Compresión del núcleo confinado'],
  ['column.shear', 'Sección por corte-fricción'],
  ['solera.steel', 'Tracción de la solera y refuerzo mínimo'],
  ['section.width', 'Ancho no menor que el espesor del muro'],
  ['section.depth', 'Peralte mínimo'],
  ['concrete.minimum', "Resistencia del concreto f'c"],
  ['ties.diameter', 'Diámetro mínimo del estribo'],
  ['ties.missing', 'Al menos dos estribos'],
  ['ties.first', 'Primer y último estribo'],
  ['ties.joint', 'Estribos en la unión con la solera'],
  ['ties.footing', 'Estribos dentro de la cimentación'],
  ['ties.hooks', 'Estribo cerrado con ganchos a 135°'],
  ['ties.start', 'Separación de estribos en el extremo inferior'],
  ['ties.middle', 'Separación de estribos en la zona central'],
  ['ties.end', 'Separación de estribos en el extremo superior'],
  ['ties.ends', 'Separación de estribos'],
  ['cover.minimum', 'Recubrimiento'],
  ['aggregate.form', 'Agregado frente a la menor dimensión'],
  ['bars.clear', 'Espaciamiento libre entre barras'],
  ['bars.restraint', 'Restricción lateral de las barras'],
  ['bars.minimumDiameter', 'Diámetro mínimo de las barras'],
  ['anchorage', 'Anclaje recto de las barras'],
  ['geometry.hookTails', 'Ganchos del estribo dentro del núcleo'],
  ['geometry', 'Geometría del armado'],
  ['project.steelRatio', 'Cuantía máxima'],
  ['project.barCount', 'Número máximo de barras'],
  ['project', 'Criterios del proyecto'],
  ['scope', 'Alcance del procedimiento'],
];

export function checkLabel(check: Pick<VerificationCheck, 'id' | 'description'>): string {
  return LABELS.find(([prefix]) => check.id === prefix || check.id.startsWith(`${prefix}.`))?.[1] ?? check.description;
}

/** Where the norm states it: "E.070 27.3.a.2". */
export const checkReference = (check: Pick<VerificationCheck, 'reference'>) => `${check.reference.code} ${check.reference.clause}`.trim();
