import { units } from '@app-alba/engineering-units';
import { stairContributions, stairStripLoads } from '@app-alba/analysis-core';
import { e070_2006, E030StaticAnalysis2026, E030DriftAndSeparation2026 } from '@app-alba/peru-rne';
import { E070GlobalShearMath } from '@app-alba/peru-rne/masonry-shear-math';
import { Confinement } from '@app-alba/peru-rne/numeric/Confinement';
import { BuildingShearVerification, type BuildingShearRequest, type LocalShearResult } from '@app-alba/building-analysis';
import { rneDesignParameters } from '@app-alba/masonry-design-integration';
import { check, printed, type CheckSpec } from '../compare.js';
import type { VerificationCheck, VerificationReport } from '../types.js';
import {
  COLUMNS, CRACKED_WALLS, STAIR, DESIGN_ROWS, DISPLACEMENTS, ELASTIC, GLOBAL_STRENGTH, LEVELS, MATERIALS, SEISMIC, SOURCE, WALLS,
  X2_SHEAR_STRENGTH, X2_TRANSFORMED_THICKNESS, type Direction,
} from './data.js';

const tf = (value: number) => ({ value, unit: 'tf' as const }), m = (value: number) => ({ value, unit: 'm' as const });
const toTf = (kN: number) => units.convert(kN, 'kN', 'tf');
const kN = (t: number) => units.convert(t, 'tf', 'kN');
const level = (story: number) => `N${story}`;

/** §5: thickness, density of walls and axial stress, by E.070 19. */
function minimumRequirements(): CheckSpec[] {
  const rules = e070_2006.minimumRequirements, group = 'Requisitos mínimos';
  const density = (direction: Direction) => {
    const walls = WALLS.filter((wall) => wall.direction === direction).flatMap((wall) =>
      Array.from({ length: wall.count }, () => ({ lengthM: m(wall.length), thicknessM: m(wall.concrete ? X2_TRANSFORMED_THICKNESS : MATERIALS.thickness) })));
    return rules.checkWallDensity({ seismicZoneFactor: SEISMIC.zoneFactor, useFactor: SEISMIC.useFactor, soilFactor: SEISMIC.soilFactor, stories: SEISMIC.stories, floorAreaM2: { value: SEISMIC.planArea, unit: 'm2' }, walls }).demand!.value;
  };
  const stress = (mpa: number) => units.convert(mpa, 'MPa', 'tf/m2'), fm = { value: MATERIALS.fm, unit: 'tf/m2' as const };
  const axial = rules.checkAxialStress({ serviceDeadLoadKN: tf(10.53), serviceLiveLoadKN: tf(0), wallLengthM: m(1), effectiveThicknessM: m(MATERIALS.thickness), clearHeightM: m(MATERIALS.clearHeight), fmMpa: fm });
  return [
    { id: 'min-thickness', group, quantity: 'Espesor efectivo mínimo h/20', unit: 'm', location: { page: 4, section: '5.1' }, published: printed(0.12), computed: rules.minimumWallThickness(m(MATERIALS.clearHeight), 3) },
    { id: 'density-required', group, quantity: 'Densidad mínima Z U S N / 56', unit: '-', location: { page: 5, section: '5.2' }, published: printed(0.0286, 4), computed: rules.requiredWallDensity({ seismicZoneFactor: SEISMIC.zoneFactor, useFactor: SEISMIC.useFactor, soilFactor: SEISMIC.soilFactor, stories: SEISMIC.stories }) },
    { id: 'density-x', group, quantity: 'Densidad de muros en X', unit: '-', location: { page: 5, table: '1' }, published: printed(0.0489, 4), computed: density('x') },
    { id: 'density-y', group, quantity: 'Densidad de muros en Y', unit: '-', location: { page: 5, table: '1' }, published: printed(0.0375, 4), computed: density('y') },
    { id: 'axial-allowable', group, quantity: 'Esfuerzo axial admisible Fa', unit: 't/m²', location: { page: 5, section: '5.3' }, published: printed(93.8, 1), computed: stress(rules.allowableAxialStress(fm, m(MATERIALS.clearHeight), m(MATERIALS.thickness))) },
    { id: 'axial-y3', group, quantity: 'Esfuerzo axial del muro Y3', unit: 't/m²', location: { page: 6, section: '5.3' }, published: printed(81, 0), computed: stress(axial.demand!.value) },
  ];
}

/** §6.1, Fig. 3 and Table 2: the stair's weight and what it gives its supports, by the program's stair. */
function stair(): CheckSpec[] {
  const group = 'Escalera', location = { page: 7, table: '2' }, figure = { page: 7, section: '6.1' };
  const loads = stairStripLoads({ segments: [{ kind: 'landing', run: STAIR.landing }, { kind: 'flight', run: STAIR.flight, riser: STAIR.riser, tread: STAIR.tread }, { kind: 'landing', run: STAIR.landing }],
    waist: STAIR.waist, unitWeight: STAIR.unitWeight, finishes: STAIR.finishes, live: STAIR.live });
  const flight = loads.segments[1]!, landing = loads.segments[0]!;
  return [
    { id: 'stair-flight-self', group, quantity: 'Peso propio del tramo inclinado', unit: 't/m²', location: figure, published: printed(STAIR.published.flightSelfWeight), computed: flight.selfWeight },
    { id: 'stair-flight-dead', group, quantity: 'Carga muerta del tramo inclinado', unit: 't/m²', location: figure, published: printed(STAIR.published.flightDead), computed: flight.dead },
    { id: 'stair-landing-dead', group, quantity: 'Carga muerta del descanso', unit: 't/m²', location: { page: 7, section: 'Fig. 3' }, published: printed(STAIR.published.landingDead), computed: landing.dead },
    { id: 'stair-reaction-dead', group, quantity: 'Reacción muerta por tramo, RD', unit: 't/m', location, published: printed(STAIR.published.reactionDead), computed: loads.end.dead },
    { id: 'stair-reaction-live', group, quantity: 'Reacción viva por tramo, RL', unit: 't/m', location, published: printed(STAIR.published.reactionLive), computed: loads.end.live },
    { id: 'stair-on-x2', group, quantity: 'Escalera sobre cada X2, por la viga del eje A (RD + 0.25 RL)', unit: 't', location: { page: 8, section: '6.3' }, published: printed(STAIR.published.onX2), computed: stairOnX2() },
  ];
}

/**
 * §6.1: the two flights that meet on the central beam of axis A, side by side, each as wide as half of it: the one of
 * the storey that arrives and the one of the storey above that leaves, the beam's halves on the two X2, as the
 * program meters a stair on a lintel, with 25 % of its live load.
 */
function stairOnX2(): number {
  const half = STAIR.beamSpan / 2, rect = (handle: string, x0: number, x1: number, owner?: string) => ({ tag: owner ?? handle,
    geometry: { handle, type: 'Polyline' as const, closed: true, length: 2 * (x1 - x0 + 0.12), area: (x1 - x0) * 0.12,
      points: [{ x: x0, y: 0, z: 0 }, { x: x1, y: 0, z: 0 }, { x: x1, y: 0.12, z: 0 }, { x: x0, y: 0.12, z: 0 }] }, ...(owner ? { sourceHandle: 'A', owner: { handle: owner, tag: 'X2' } } : {}) });
  const geometry = { walls: [rect('X2a', -1.5, 0), rect('X2b', STAIR.beamSpan, STAIR.beamSpan + 1.5)], lintels: [rect('A:a', 0, half, 'X2a'), rect('A:b', half, STAIR.beamSpan, 'X2b')], slabs: [] as ReturnType<typeof rect>[] };
  const strip = { segments: [{ kind: 'landing' as const, run: STAIR.landing }, { kind: 'flight' as const, run: STAIR.flight, riser: STAIR.riser, tread: STAIR.tread }, { kind: 'landing' as const, run: STAIR.landing }],
    waist: STAIR.waist, unitWeight: STAIR.unitWeight, finishes: STAIR.finishes, live: STAIR.live };
  const on = (x: number, below?: boolean) => ({ handle: 'A', at: { x, y: 0.12 }, across: { x: 1, y: 0 }, ...(below ? { below } : {}) });
  const flight = (name: string, x: number, below: boolean) => ({ name, width: half, strip, start: on(x, below), end: on(x) });
  const arriving = stairContributions(geometry, [flight('arriba', half / 2, true)], 0.25), leaving = stairContributions(geometry, [flight('sube', half * 1.5, true)], 0.25, 'below');
  return [...arriving, ...leaving].filter((item) => item.sourceHandle === 'X2a').reduce((sum, item) => sum + item.weight, 0);
}

/** §7: the static analysis of the moderate earthquake, by the formulas of the E.030 with the factors of the document. */
function seismicForces(): CheckSpec[] {
  const analysis = new E030StaticAnalysis2026(), drift = new E030DriftAndSeparation2026(), group = 'Fuerzas sísmicas';
  const period = analysis.approximatePeriod(m(SEISMIC.height), 'masonryDualOrWalls');
  const weight = LEVELS.reduce((sum, item) => sum + item.weight, 0);
  const base = toTf(analysis.baseShear({ zoneFactor: SEISMIC.zoneFactor, useFactor: SEISMIC.useFactor, soilFactor: SEISMIC.soilFactor, amplificationFactor: SEISMIC.amplification, reductionFactor: SEISMIC.moderateR, seismicWeight: tf(weight) }).baseShearKN);
  const forces = analysis.distributeByHeight(tf(base), LEVELS.map((item) => ({ level: item.level, weight: tf(item.weight), height: m(item.height) })), { value: period, unit: 's' }).map((item) => toTf(item.forceKN));
  const severe = new E070GlobalShearMath();
  const rayleigh = (direction: Direction) => analysis.rayleighPeriod(LEVELS.map((item, n) => ({ weight: tf(item.weight), lateralForce: tf(item.force), displacement: m(DISPLACEMENTS[direction][n]!) })), true);
  const table8 = { page: 12, table: '8' };
  return [
    { id: 'period-approximate', group, quantity: 'Período T = hn / 60', unit: 's', location: { page: 12, section: '7.1' }, published: printed(0.17), computed: period },
    { id: 'base-shear', group, quantity: 'Cortante basal H = Z U C S P / R', unit: 't', location: table8, published: printed(72.00), computed: base },
    ...LEVELS.map((item, n): CheckSpec => ({ id: `force-${item.level}`, group, quantity: `Fuerza de inercia F${item.level}`, unit: 't', location: table8, published: printed(item.force), computed: forces[n]! })),
    ...LEVELS.map((item, n): CheckSpec => ({ id: `severe-${item.level}`, group, quantity: `Cortante del sismo severo VE${item.level} = 2 H${item.level}`, unit: 't', location: table8, published: printed(item.severe),
      computed: severe.severeFromModerate(forces.slice(n).reduce((sum, value) => sum + value, 0)) })),
    { id: 'eccentricity-x', group, quantity: 'Excentricidad accidental, sismo en X', unit: 'm', location: { page: 13, section: '7.2' }, published: printed(0.41), computed: analysis.accidentalEccentricity(m(SEISMIC.planY)) },
    { id: 'eccentricity-y', group, quantity: 'Excentricidad accidental, sismo en Y', unit: 'm', location: { page: 13, section: '7.2' }, published: printed(0.84), computed: analysis.accidentalEccentricity(m(SEISMIC.planX)) },
    { id: 'drift-x', group, quantity: 'Distorsión inelástica máxima en X, 0.75 R d / h', unit: '-', location: { page: 18, table: '11' }, published: printed(0.0017, 4), computed: drift.drift(m(drift.amplifiedDisplacement(m(0.00094), SEISMIC.moderateR, true)), m(MATERIALS.storyHeight)) },
    { id: 'drift-y', group, quantity: 'Distorsión inelástica máxima en Y, 0.75 R d / h', unit: '-', location: { page: 18, table: '12' }, published: printed(0.0016, 4), computed: drift.drift(m(drift.amplifiedDisplacement(m(0.00088), SEISMIC.moderateR, true)), m(MATERIALS.storyHeight)) },
    { id: 'drift-limit', group, quantity: 'Distorsión máxima de la albañilería', unit: '-', location: { page: 17, section: '7.6' }, published: printed(0.005, 3), computed: drift.driftLimit('masonry') },
    // With the values of Table 13, 2π √(Σ W D² / (g Σ F D)) is 0.1992 s, by hand with g = 9.8 m/s²; the document prints 0.197 s.
    { id: 'rayleigh-x', group, quantity: 'Período por la fórmula de Rayleigh, X', unit: 's', location: { page: 19, table: '13' }, published: printed(0.197, 3), computed: rayleigh('x'),
      difference: { reason: 'Con los valores de la propia Tabla 13 la fórmula da 0.1992 s; el ejemplo imprime 0.197 s (su análisis modal da 0.198 s).', expected: 0.1992 } },
    { id: 'rayleigh-y', group, quantity: 'Período por la fórmula de Rayleigh, Y', unit: 's', location: { page: 19, table: '13' }, published: printed(0.187, 3), computed: rayleigh('y') },
  ];
}

/**
 * The building's shear verification of the program, given the walls, their gravity loads and the moderate
 * earthquake's forces of the document: each direction's case loads its own walls, the other walls not at all, as the
 * document's plane frames do. The placas X2 are left to E.060, as the program does.
 */
function shearVerification(): LocalShearResult {
  const masonry = WALLS.filter((wall) => !wall.concrete);
  const tags = masonry.flatMap((wall) => Array.from({ length: wall.count }, (_, k) => ({ wall, tag: `${wall.id}-${k + 1}` })));
  const stories = [1, 2, 3, 4];
  const actions = (direction: Direction) => tags.flatMap(({ wall, tag }) => stories.map((story) => {
    const [shear, moment] = wall.direction === direction ? ELASTIC[wall.id]![story - 1]! : [0, 0];
    return { wallId: tag, levelId: level(story), direction: wall.direction, station: 'bottom' as const, shear: kN(shear), moment: kN(moment) };
  }));
  const request = {
    input: { seismicLiveLoadFactor: 0.25, masonryUnit: { material: 'clay' }, levels: stories.map((story) => ({ id: level(story), elevation: MATERIALS.storyHeight * story })) },
    metering: { masonryProperties: { masonryShearStrengthMpa: units.convert(MATERIALS.vm, 'tf/m2', 'MPa') } },
    // Pg as the document gives it, already PD + 0.25 PL.
    verification: { axialByLevel: tags.flatMap(({ wall, tag }) => stories.map((story) => ({ tag, levelId: level(story), direction: wall.direction,
      serviceDeadLoad: kN(wall.gravity[story - 1]!), serviceLiveLoad: 0, wallLength: wall.length, effectiveThickness: MATERIALS.thickness }))) },
    analysis: {
      seismic: { level: 'moderate' },
      engines: [{ engine: 'documento', cases: (['x', 'y'] as const).map((direction) => ({ direction, caseId: `S${direction.toUpperCase()}`, converged: true, wallActions: actions(direction) })) }],
      levels: LEVELS.map((item) => ({ id: level(item.level), storyShearKN: kN(item.severe / 2) })),
    },
  } as unknown as BuildingShearRequest;
  return new BuildingShearVerification().calculate(request);
}

/** Tables 16 to 20, wall by wall, and the global strength of each storey. */
function wallDesign(): CheckSpec[] {
  const result = shearVerification(), group = 'Diseño de muros';
  const row = (wall: string, story: number) => {
    const direction = wall.startsWith('X') ? 'X' : 'Y', found = result.rows.find((item) => item.wallId === `${wall}-1` && item.levelId === level(story) && item.caseId === `S${direction}`);
    if (!found) throw new Error(`Sin fila de verificación para ${wall}, piso ${story}.`);
    return found;
  };
  // The document rounds α to two decimals before it takes it into Vm: half a unit of it moves Vm by 0.5 v'm t L × 0.005,
  // and with it 0.55 Vm, the first storey's Vm1 / Ve1 and the Vu and Mu it gives.
  const note = 'Incluye el redondeo de α a dos decimales que el ejemplo arrastra a Vm, Vm1 / Ve1, Vu y Mu.';
  const alphaRounding = (wall: string, story: number) => {
    const length = WALLS.find((item) => item.id === wall)!.length, [shear, moment] = ELASTIC[wall]![story - 1]!, alpha = shear * length / moment;
    return alpha > 1 / 3 && alpha < 1 ? 0.5 * MATERIALS.vm * MATERIALS.thickness * length * 0.005 : 0;
  };
  const specs = DESIGN_ROWS.flatMap((published): CheckSpec[] => {
    const own = row(published.wall, published.story), location = { page: published.page, table: published.table };
    const [ve, me] = ELASTIC[published.wall]![published.story - 1]!, own1 = alphaRounding(published.wall, published.story);
    const factor = alphaRounding(published.wall, 1) / ELASTIC[published.wall]![0]![0];
    const allowance = (value: number) => (value > 0 ? { allowance: { value, note } } : {});
    const name = `${published.wall === 'Y1' ? 'Y1-Y2' : published.wall}, piso ${published.story}`, id = `${published.wall}-${published.story}`;
    const specs: CheckSpec[] = [
      { id: `${id}-alpha`, group, quantity: `α = Ve L / Me, ${name}`, unit: '-', location, published: printed(published.alpha), computed: own.alpha },
      { id: `${id}-vm`, group, quantity: `Vm, ${name}`, unit: 't', location, published: printed(published.vm), computed: toTf(own.capacity), ...allowance(own1) },
      { id: `${id}-allowable`, group, quantity: `0.55 Vm, ${name}`, unit: 't', location, published: printed(published.allowable), computed: toTf(own.allowable), ...allowance(0.55 * own1) },
      { id: `${id}-factor`, group, quantity: `Vm1 / Ve1, ${name}`, unit: '-', location, published: printed(published.factor), computed: own.amplification ?? NaN, ...allowance(factor) },
      { id: `${id}-vu`, group, quantity: `Vu, ${name}`, unit: 't', location, published: printed(published.vu), computed: toTf(own.ultimateShear ?? NaN), ...allowance(ve * factor) },
      { id: `${id}-mu`, group, quantity: `Mu, ${name}`, unit: 't·m', location, published: printed(published.mu), computed: toTf(own.ultimateMoment ?? NaN), ...allowance(me * factor) },
    ];
    if (published.story > 1) {
      // Tables 19 and 20: Y5 cracks in the second storey, Vu 8 % above Vm; in the third, 1 % above, which the document
      // accepts as not cracked within 5 %. E.070 8.6.2 asks Vmi > Vui with no margin, and so does the program.
      const cracked = published.vu >= published.vm, accepted = cracked && published.vu <= 1.05 * published.vm;
      specs.push({ id: `${id}-cracked`, group, quantity: `Agrietado por corte (1 sí, 0 no), ${name}`, unit: '-', location, published: printed(cracked && !accepted ? 1 : 0, 3), computed: own.cracked ? 1 : 0,
        ...(accepted ? { difference: { reason: 'El ejemplo admite Vu hasta 5 % mayor que Vm sin agrietamiento; la E.070 (8.6.2) pide Vm > Vu sin margen.', expected: 1 } } : {}) });
    }
    return specs;
  });
  const global = GLOBAL_STRENGTH.map((published): CheckSpec => {
    const own = result.global!.rows.find((item) => item.caseId === `S${published.direction.toUpperCase()}` && item.levelId === level(published.story));
    if (!own) throw new Error(`Sin resistencia global en ${published.direction}, piso ${published.story}.`);
    const placas = WALLS.filter((wall) => wall.concrete && wall.direction === published.direction).reduce((sum, wall) => sum + wall.count * X2_SHEAR_STRENGTH, 0);
    return { id: `global-${published.direction}-${published.story}`, group: 'Resistencia global', quantity: `ΣVm en ${published.direction.toUpperCase()}, piso ${published.story}`, unit: 't', location: { page: published.page, table: published.table },
      published: printed(published.sum), computed: toTf(own.capacity),
      ...(placas ? { difference: { reason: 'El ejemplo suma la resistencia de las placas X2 (Vc de la E.060); el programa suma solo la de los muros de albañilería y deja las placas a la E.060.', expected: published.sum - placas } } : {}) };
  });
  return [...specs, ...global];
}

/** Tables 21 and 22: the confinement of the walls cracked in the first storey, by the rules of the program. */
function confinement(): CheckSpec[] {
  const code = new Confinement(rneDesignParameters({ force: 'tf', length: 'cm' }).confinement), { fc, fy, friction, cover, hoopLeg } = MATERIALS;
  const height = MATERIALS.storyHeight * 100, thickness = MATERIALS.thickness * 100, group = 'Columnas de confinamiento';
  const specs = COLUMNS.flatMap((column): CheckSpec[] => {
    const wall = CRACKED_WALLS.find((item) => item.wall === column.wall)!, location = { page: wall.page, table: wall.table }, name = `${column.id} de ${column.wall}`;
    const actions = code.columnActions({ vm: wall.vm, ultimateMoment: wall.mu * 100, height, wallLength: wall.length * 100, largestPanel: wall.panel * 100,
      columnCount: wall.columns, gravity: wall.pc + column.pt, position: column.position, cracked: true });
    const id = `${column.wall}-${column.id}`;
    const specs: CheckSpec[] = [
      { id: `${id}-shear`, group, quantity: `Vc, ${name}`, unit: 't', location, published: printed(column.shear), computed: actions.shear },
      { id: `${id}-tension`, group, quantity: `T, ${name}`, unit: 't', location, published: printed(column.tension), computed: actions.tension },
      { id: `${id}-compression`, group, quantity: `C, ${name}`, unit: 't', location, published: printed(column.compression), computed: actions.compression,
        ...(column.pt ? { difference: { reason: 'La E.070 (8.6.3, Tabla 11) incluye en Pc la carga de los muros transversales (8.3.6), también para la compresión; el ejemplo la descuenta solo de la tracción.', expected: column.compression + column.pt } } : {}) },
    ];
    const design = column.design;
    if (!design) return specs;
    const transverseWall = design.delta === 1, section = design.section;
    const area = section ? section.width * section.depth : design.core, core = section ? (section.width - 2 * cover) * (section.depth - 2 * cover) : design.core;
    const input = { ...actions, fc, fy, friction, area, coreArea: core, wallThickness: thickness, transverseWall, cracked: true };
    const steel = code.columnSteelCapacityChecks(input);
    specs.push(
      { id: `${id}-steel`, group, quantity: `As = (T + Vc / μ) / (φ fy), ${name}`, unit: 'cm²', location, published: printed(design.steel), computed: steel.combinedRequired },
      // Step 17 gives the core that carries the document's C with the steel placed; at that core the program's rule carries the same C.
      { id: `${id}-core`, group, quantity: `C que resiste el núcleo An = ${design.core} cm², ${name}`, unit: 't', location, published: printed(column.compression), computed: code.columnCompressionCapacity(fc, fy, design.core, design.placed, transverseWall) },
      { id: `${id}-friction`, group, quantity: `Acf = Vc / (0.2 f'c φ), mínimo 15 t, ${name}`, unit: 'cm²', location, published: printed(design.friction, 0), computed: code.columnRequirements(input).minimumConcreteArea },
    );
    if (section) {
      const ties = code.confinedTieLimits({ fc, fyt: fy, area, coreArea: core, coreWidth: section.width - 2 * cover, depth: section.depth, legArea: hoopLeg });
      const minimum = steel.minimumRequired;
      specs.push(
        { id: `${id}-minimum`, group, quantity: `As mínimo, ${name} de ${section.width}x${section.depth}`, unit: 'cm²', location, published: printed(section.minimumSteel), computed: minimum,
          ...(minimum > section.minimumSteel + 0.01 ? { difference: { reason: 'La fila 22 imprime solo 0.1 f\'c Ac / fy; la E.070 (8.6.4) pide además 4 φ 8 mm, que el ejemplo aplica en el paso 14 y el programa en el mínimo.', expected: Math.max(section.minimumSteel, Math.PI * 0.8 ** 2) } } : {}) },
        { id: `${id}-spacing`, group, quantity: `Espaciamiento máximo de estribos, ${name}`, unit: 'cm', location, published: printed(section.spacing), computed: ties.maximumSpacing },
        { id: `${id}-zone`, group, quantity: `Zona de confinamiento, ${name}`, unit: 'cm', location, published: printed(section.zone, 0), computed: ties.endLength },
      );
    }
    return specs;
  });
  const soleras = CRACKED_WALLS.flatMap((wall): CheckSpec[] => {
    const location = { page: wall.page, table: wall.table }, tension = code.soleraTension(wall.vm, wall.panel * 100, wall.length * 100);
    const steel = code.requiredSoleraSteel(tension, fc, 20 * 12, fy), minimum = Math.PI * 0.8 ** 2;
    return [
      { id: `${wall.wall}-solera-tension`, group: 'Soleras', quantity: `Ts = Vm Lm / 2 L, solera de ${wall.wall}`, unit: 't', location, published: printed(wall.solera.tension), computed: tension },
      { id: `${wall.wall}-solera-steel`, group: 'Soleras', quantity: `As de la solera de ${wall.wall}`, unit: 'cm²', location, published: printed(wall.solera.steel), computed: steel,
        ...(wall.solera.steel < minimum ? { difference: { reason: 'La fila 30 imprime Ts / (φ fy); el ejemplo y el programa colocan como mínimo 4 φ 8 mm (E.070 8.6.3 c).', expected: minimum } } : {}) },
    ];
  });
  return [...specs, ...soleras];
}

/** The example of San Bartolomé (PUCP, 2006), recomputed with the program, value by value. */
export function sanBartolome2006(): VerificationReport {
  const checks: VerificationCheck[] = [...minimumRequirements(), ...stair(), ...seismicForces(), ...wallDesign(), ...confinement()].map(check);
  return { source: SOURCE, checks };
}
