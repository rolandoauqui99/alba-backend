/**
 * The envelope of a confined masonry wall failing in shear, as Alcocer, Hernández and Sandoval idealise it from tests
 * in Mexico: "Envolvente de resistencia lateral de piso para estructuras de mampostería confinada", Revista de
 * Ingeniería Sísmica 89 (2013) 24–54, equations (7) to (24) and Figure 8.
 *
 * It starts at the diagonal cracking of the wall, Vagr, reached with its effective elastic stiffness Ke. Here Vagr is
 * the Vm of E.070 26.3, the force of diagonal cracking of the masonry, in place of the expression of the Mexican code
 * the paper takes: that substitution is the program's, not the paper's.
 */
/** The shares and the secant stiffnesses that place the points of an envelope. */
export interface BackboneModel {
  readonly source: string;
  readonly dowelShare: number;
  readonly peakStiffness: number;
  readonly ultimateStrength: number;
  readonly ultimateStiffness: number;
  readonly lastStrength: number;
  readonly lastStiffness: number;
}

export const ALCOCER_2013: BackboneModel = Object.freeze({
  source: 'Alcocer, Hernández y Sandoval (2013), Revista de Ingeniería Sísmica 89, 24–54',
  /** (10)–(11): Vmáx = (1 + x) Vagr, the dowel action of the bars of the tie-columns (Flores y Alcocer, 2001). */
  dowelShare: 0.25,
  /** (14): secant stiffness at the peak over Ke. */
  peakStiffness: 0.25,
  /** (22): the ultimate state, at 80% of the peak (Tomaževič, 1999). */
  ultimateStrength: 0.8,
  /** (24): secant stiffness at the ultimate state over Ke. */
  ultimateStiffness: 0.1125,
  /** (16): the last point of the envelope, at 40% of the peak. */
  lastStrength: 0.4,
  /** (17): secant stiffness at that point over Ke. */
  lastStiffness: 0.03,
});

/**
 * A post of masonry with no tie-columns, as a sill under a window: the same envelope with no dowel action, Vmáx =
 * Vagr (x = 0). The paper is about confined walls; taking it for these posts is the program's choice.
 */
export const WITHOUT_DOWELS: BackboneModel = Object.freeze({ ...ALCOCER_2013, dowelShare: 0 });

export interface BackbonePoint {
  /** Lateral displacement of the wall over its height, m. */
  displacement: number;
  /** Shear, kN. */
  force: number;
}

/** The four points of Figure 8: cracking, peak, ultimate state and the last one. */
export interface WallShearBackbone {
  cracking: BackbonePoint;
  peak: BackbonePoint;
  ultimate: BackbonePoint;
  last: BackbonePoint;
}

/**
 * The envelope of a wall from its cracking shear and its elastic stiffness: each point at the secant stiffness the
 * paper gives it. Every point is a fraction of Vagr and a multiple of dagr = Vagr / Ke.
 */
export function confinedMasonryBackbone(crackingShear: number, elasticStiffness: number, model: BackboneModel = ALCOCER_2013): WallShearBackbone {
  if (!(crackingShear > 0)) throw new RangeError('La fuerza de agrietamiento diagonal del muro debe ser positiva.');
  if (!(elasticStiffness > 0)) throw new RangeError('La rigidez elástica del muro debe ser positiva.');
  const peak = (1 + model.dowelShare) * crackingShear;
  const at = (force: number, secant: number): BackbonePoint => ({ displacement: force / (secant * elasticStiffness), force });
  return {
    cracking: at(crackingShear, 1),
    peak: at(peak, model.peakStiffness),
    ultimate: at(model.ultimateStrength * peak, model.ultimateStiffness),
    last: at(model.lastStrength * peak, model.lastStiffness),
  };
}

/**
 * The part of the envelope the shear deformation of the wall takes, its flexure staying elastic: from each total
 * displacement, the flexural one of its force. Its first branch is then the elastic shear stiffness, as it should.
 */
export function shearPartOf(backbone: WallShearBackbone, flexuralStiffness: number): WallShearBackbone {
  if (!(flexuralStiffness > 0)) throw new RangeError('La rigidez a flexión del muro debe ser positiva.');
  const shear = (point: BackbonePoint): BackbonePoint => ({ displacement: point.displacement - point.force / flexuralStiffness, force: point.force });
  const result = { cracking: shear(backbone.cracking), peak: shear(backbone.peak), ultimate: shear(backbone.ultimate), last: shear(backbone.last) };
  const order = [result.cracking, result.peak, result.ultimate, result.last];
  if (order.some((point, i) => !(point.displacement > (i ? order[i - 1]!.displacement : 0))))
    throw new RangeError('La flexión del muro es más flexible que su envolvente: la deformación por corte no crece.');
  return result;
}
