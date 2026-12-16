import { E060_2009_COMBINATIONS } from '@app-alba/peru-rne';
import type { BuildingVerificationResult, EngineSummary } from '../../../shared/contracts.js';
import type { SafeCombination, SafeConcrete, SafeFoundationModel, SafeFrame, SafeFrameLoad, SafePattern, SafeSection } from '../../../shared/safe.js';
import { modelValueIn } from '../../../shared/units.js';
import { foundationLayout } from '../foundations/foundationLayout.js';
import { foundationBeamOf, footingOf, plinthOf, soilOf, soilSeismicFactor } from '../foundations/soil.js';
import { baseLevelOf, baseRows, baseSeismicActions } from '../foundations/wallBases.js';
import { sameTag } from '../geometry.js';
import type { ConfinementElementRecord, ProjectSettings } from '../ProjectDocument.js';

/** E.060 8.5.2: Ec = 4700 √f'c in MPa; 8.5.5 ν = 0.20 is taken; E.020 Anexo 1: 24 kN/m³ reinforced concrete. */
const POISSON = 0.2, THERMAL = 1e-5, UNIT_WEIGHT = 24;
const DEAD = 'CM', LIVE = 'CV';
const seismicPattern = (caseId: string) => `CS ${caseId}`;
const mpa = (stress: number) => modelValueIn(stress, 'stress', 'MPa');
const cm = (metres: number) => Math.round(metres * 100);

/** A concrete by its f'c, named by it so that elements of the same strength share one. */
function concrete(strength: number): SafeConcrete {
  const fc = mpa(strength);
  return { name: `Concreto ${Number(fc.toFixed(1))} MPa`, strength, modulus: strength * 4700 / Math.sqrt(fc), poisson: POISSON, thermal: THERMAL, unitWeight: UNIT_WEIGHT };
}

export type SafeModelResult = { model: SafeFoundationModel } | { blocked: string };

/**
 * The foundation designed in step 8 as SAFE takes it, for SAFE to check it as a foundation on springs:
 * - the footings, as the layout unites them, one slab of their thickness on the soil's subgrade modulus, the rooms they
 *   close as openings;
 * - each wall's sobrecimiento a beam along its axis, as deep as it stands over the footing plus the footing, as wide as
 *   it is; each foundation beam as designed;
 * - the walls' service loads at the base of the building on their sobrecimientos: the dead and live ones uniform, and,
 *   for each seismic case, its axial force uniform with its moment as a straight line, P/L ∓ 6M/L² at the ends;
 * - the fill over the footings, at the average unit weight of the soil settings over the height from the top of the
 *   footing to the natural ground, the self weight of the concrete counted apart by SAFE;
 * - the combinations of E.060 9.2 for the design, and the service ones for the pressures, the earthquake by the factor
 *   of E.060 15.2.4 where the project takes it.
 * Nothing is designed here: what SAFE is given is what ALBA designed and loaded.
 */
export function safeFoundationModel(settings: ProjectSettings, records: readonly ConfinementElementRecord[], verification: BuildingVerificationResult | undefined, engine: EngineSummary | undefined): SafeModelResult {
  const soil = soilOf(settings);
  if (!soil.subgradeModulus) return { blocked: 'Falta el módulo de balasto del suelo en Diseñar > Cimentación.' };
  if (!verification) return { blocked: 'Ejecuta Verificación axial para tener las cargas de los muros.' };
  const layout = foundationLayout(settings, records);
  if (!layout) return { blocked: 'Diseña la cimentación en el paso 8.' };
  const footing = footingOf(soil), plinth = plinthOf(soil), beam = foundationBeamOf(soil);

  const concretes = new Map<string, SafeConcrete>();
  const material = (strength: number) => { const item = concrete(strength); concretes.set(item.name, item); return item.name; };
  const footingMaterial = material(footing.concreteStrength), plinthMaterial = material(plinth.concreteStrength);

  const sections = new Map<string, SafeSection>();
  const section = (prefix: string, materialName: string, depth: number, width: number) => {
    const name = `${prefix} ${cm(width)}x${cm(depth)}`;
    sections.set(name, { name, material: materialName, depth, width });
    return name;
  };
  // The sobrecimiento and the footing under it work as one inverted T.
  const plinthSection = section('Sobrecimiento', plinthMaterial, plinth.height + footing.thickness, plinth.width);
  const frames: SafeFrame[] = layout.walls.map((wall) => {
    const { center, axis, length } = wall.plinth, half = length / 2;
    return { name: `SC ${wall.wallId}`, role: 'plinth', section: plinthSection, start: { x: center.x - axis.x * half, y: center.y - axis.y * half }, end: { x: center.x + axis.x * half, y: center.y + axis.y * half } };
  });
  const beamMaterial = layout.beams.length ? material(beam.concreteStrength) : '';
  frames.push(...layout.beams.map((item): SafeFrame => ({ name: `VC ${item.id}`, role: 'beam', section: section('Viga de cimentación', beamMaterial, item.depth, item.width), start: item.start, end: item.end })));

  const base = baseLevelOf(verification), rows = baseRows(verification, base);
  const cases = new Set<string>();
  const frameLoads: SafeFrameLoad[] = layout.walls.flatMap((wall) => {
    const row = rows.find((item) => sameTag(item.tag, wall.wallId));
    if (!row || !(row.wallLength > 0)) return [];
    const frame = `SC ${wall.wallId}`, length = row.wallLength, uniform = (pattern: string, load: number): SafeFrameLoad => ({ frame, pattern, start: load / length, end: load / length });
    const seismic = baseSeismicActions(engine, row, base).map(({ caseId, axial, moment }): SafeFrameLoad => {
      cases.add(caseId);
      const mean = axial / length, slope = 6 * moment / (length * length);
      return { frame, pattern: seismicPattern(caseId), start: mean - slope, end: mean + slope };
    });
    return [uniform(DEAD, row.serviceDeadLoad), uniform(LIVE, row.serviceLiveLoad), ...seismic];
  });

  const patterns: SafePattern[] = [{ name: DEAD, kind: 'dead', selfWeight: 1 }, { name: LIVE, kind: 'live', selfWeight: 0 }, ...[...cases].map((caseId): SafePattern => ({ name: seismicPattern(caseId), kind: 'seismic', selfWeight: 0 }))];
  const areas = layout.footings.map((ring, n) => ({ name: `Cimiento ${n + 1}`, outline: ring.outline, holes: ring.holes.map((hole, h) => ({ name: `Cimiento ${n + 1} abertura ${h + 1}`, outline: hole })) }));
  const fill = soil.unitWeight * Math.max(0, soil.depth - footing.thickness);
  const areaLoads = fill > 0 ? areas.map((area) => ({ area: area.name, pattern: DEAD, value: fill })) : [];

  const seismicCases = [...cases];
  const strength: SafeCombination[] = E060_2009_COMBINATIONS.flatMap((combination) => {
    const gravity = [{ pattern: DEAD, factor: combination.dead }, ...(combination.live ? [{ pattern: LIVE, factor: combination.live }] : [])];
    return combination.seismic
      ? seismicCases.map((caseId): SafeCombination => ({ name: `${combination.id} ${caseId}`, purpose: 'strength', factors: [...gravity, { pattern: seismicPattern(caseId), factor: combination.seismic }] }))
      : [{ name: combination.id, purpose: 'strength', factors: gravity }];
  });
  const factor = soilSeismicFactor(soil), gravity = [{ pattern: DEAD, factor: 1 }, { pattern: LIVE, factor: 1 }];
  const service: SafeCombination[] = [{ name: 'CM + CV', purpose: 'service', factors: gravity },
    ...seismicCases.flatMap((caseId) => ([1, -1] as const).map((sign): SafeCombination => ({
      name: `CM + CV ${sign > 0 ? '+' : '−'} ${factor === 1 ? '' : `${String(factor).replace('.', ',')} `}CS ${caseId}`, purpose: 'service',
      factors: [...gravity, { pattern: seismicPattern(caseId), factor: sign * factor }],
    })))];

  return { model: {
    concretes: [...concretes.values()], soil: { name: 'Suelo', subgradeModulus: soil.subgradeModulus },
    footing: { section: `Cimiento ${cm(footing.thickness)}`, material: footingMaterial, thickness: footing.thickness, areas },
    sections: [...sections.values()], frames, patterns, frameLoads, areaLoads, combinations: [...strength, ...service],
  } };
}
