export interface ConfinementParameters {
  minimumDepth: number;
  minimumSteelArea: number;
  minimumTieSpacing: number;
  maximumTieSpacing: number;
  endLength: number;
}
export interface ConfinementColumnInput {
  shear: number;
  tension: number;
  compression: number;
  fc: number;
  fy: number;
  friction: number;
  /** Ac, the gross area of the column, whatever its shape. */
  area: number;
  /** An, the area its hoops confine. */
  coreArea: number;
  wallThickness: number;
  /** δ = 1: the column has transverse walls on both sides (E.070, symbols); 0.8 with one or none. */
  transverseWall: boolean;
  cracked: boolean;
}
/** What Table 11 is worked from, for a column of a wall; `gravity` is Pc, with what the walls across bring. */
export interface ColumnActionInput {
  vm: number;
  ultimateMoment: number;
  height: number;
  wallLength: number;
  largestPanel: number;
  columnCount: number;
  gravity: number;
  position: "edge" | "interior";
  cracked: boolean;
}
/** E.070:2006 26.4: the forces of the severe earthquake, from the moderate one, by Vm1/Ve1 between 2 and 3. */
export function severeAmplification(vm: number, ve: number): number {
  if (!(ve > 0)) throw new Error("Positive elastic shear required");
  return Math.max(2, Math.min(3, vm / ve));
}
/** E.070:2006 Table 11 and 27.3–27.4. Numeric force, length and strength must be consistent. */
export class Confinement {
  constructor(private readonly limits: ConfinementParameters) {
    for (const n of Object.values(limits))
      if (!Number.isFinite(n) || n <= 0)
        throw new Error("Explicit dimensional limits required");
  }
  amplification(vm: number, ve: number) {
    return severeAmplification(vm, ve);
  }
  columnActions(i: ColumnActionInput) {
    const { shear, tension, compression } = this.columnForces(i);
    return { shear, tension, compression };
  }
  /**
   * Table 11 with what it is worked from: M = Mu − ½·Vm·h of a cracked wall (Mu alone of one that is not), F = M/L,
   * and the shear, tension and compression of the column.
   */
  columnForces(i: ColumnActionInput) {
    const M = i.ultimateMoment - (i.cracked ? 0.5 * i.vm * i.height : 0);
    const F = M / i.wallLength;
    return {
      moment: M,
      force: F,
      shear: Math.max(
        0,
        i.cracked
          ? ((i.position === "edge" ? 1.5 : 1) * i.vm * i.largestPanel) /
              (i.wallLength * (i.columnCount + 1))
          : 0,
      ),
      tension: Math.max(
        0,
        i.cracked && i.position === "interior"
          ? (i.vm * i.height) / i.wallLength - i.gravity
          : F - i.gravity,
      ),
      compression: Math.max(
        0,
        i.cracked && i.position === "interior"
          ? i.gravity - (i.vm * i.height) / (2 * i.wallLength)
          : i.gravity + F,
      ),
    };
  }
  columnRequirements(p: ConfinementColumnInput) {
    const ac = p.area,
      an = p.coreArea;
    if (!(an > 0)) throw new Error("No confined concrete core");
    const minimum = this.minimumSteel(p.fc, ac, p.fy),
      strength = p.cracked
        ? Math.max(
            (p.shear / p.friction + p.tension) / (0.85 * p.fy),
            (0.1 *
              p.fc *
              Math.max(
                this.limits.minimumDepth * p.wallThickness,
                this.frictionArea(p.shear, p.fc),
              )) /
              p.fy,
          )
        : this.tensionSteel(p.tension, p.fy),
      k = 0.85 * (p.transverseWall ? 1 : 0.8) * p.fc;
    return {
      requiredSteel: Math.max(
        minimum,
        strength,
        Math.max(0, (p.compression / 0.7 - k * an) / (p.fy - k)),
      ),
      minimumConcreteArea: Math.max(
        this.limits.minimumDepth * p.wallThickness,
        p.cracked ? this.frictionArea(p.shear, p.fc) : 0,
      ),
      coreArea: an,
    };
  }
  columnCompressionCapacity(
    fc: number,
    fy: number,
    coreArea: number,
    steelArea: number,
    transverseWall: boolean,
  ) {
    return (
      0.7 *
      (0.85 * (transverseWall ? 1 : 0.8) * fc * (coreArea - steelArea) +
        steelArea * fy)
    );
  }
  /** Acf = Vc / (0,2·f′c·φ), φ = 0,85: the concrete the shear friction asks of a column (27.3.a.1). */
  frictionArea(shear: number, fc: number) {
    return shear / (0.2 * fc * 0.85);
  }
  /** The least confinement depth times the wall's thickness: the concrete a column has at least (27.3.a.1). */
  leastColumnArea(wallThickness: number) {
    return this.limits.minimumDepth * wallThickness;
  }
  /**
   * An = As + (C/φ − As·fy) / (0,85·δ·f′c), φ = 0,7: the core the compression asks with the steel placed, the inverse
   * of columnCompressionCapacity (27.3.a.1).
   */
  requiredCore(fc: number, fy: number, compression: number, steelArea: number, transverseWall: boolean) {
    return steelArea + (compression / 0.7 - steelArea * fy) / (0.85 * (transverseWall ? 1 : 0.8) * fc);
  }
  columnShearCapacity(fc: number, area: number) {
    return 0.2 * fc * 0.85 * area;
  }
  columnSteelCapacityChecks(p: ConfinementColumnInput, _provided?: number) {
    return {
      combinedRequired: p.cracked
        ? (p.shear / p.friction + p.tension) / (0.85 * p.fy)
        : this.tensionSteel(p.tension, p.fy),
      minimumRequired: this.minimumSteel(p.fc, p.area, p.fy),
    };
  }
  soleraTension(v: number, lm: number, L: number) {
    return (v * lm) / (2 * L);
  }
  requiredSoleraSteel(t: number, fc: number, area: number, fy: number) {
    return Math.max(this.tensionSteel(t, fy), this.minimumSteel(fc, area, fy));
  }
  /** As = T / (φ·fy), φ = 0,9: the steel a tension alone asks (27.3.b, 27.4). */
  tensionSteel(tension: number, fy: number) {
    return tension / (0.9 * fy);
  }
  /** As mín = 0,1·f′c·Ac / fy, never under the least the code sets (4 bars of 8 mm). */
  minimumSteel(fc: number, area: number, fy: number) {
    return Math.max((0.1 * fc * area) / fy, this.limits.minimumSteelArea);
  }
  confinedTieLimits(p: {
    fc: number;
    fyt: number;
    area: number;
    coreArea: number;
    coreWidth: number;
    depth: number;
    legArea: number;
  }) {
    const { s1, s2, s3, s4, endLength } = this.tieSpacings(p);
    return { maximumSpacing: Math.min(s1, s2, s3, s4), endLength };
  }
  /**
   * The spacings of the hoops at a column's ends, each as 27.3.a.3 sets it: s1 = Av·fy / (0,3·tn·f′c·(Ac/An − 1)),
   * s2 = Av·fy / (0,12·tn·f′c), s3 = d/4 or 5 cm, whichever is greater, s4 = 10 cm; and the length they are kept along.
   */
  tieSpacings(p: { fc: number; fyt: number; area: number; coreArea: number; coreWidth: number; depth: number; legArea: number }) {
    const av = 2 * p.legArea;
    return {
      av,
      s1: (av * p.fyt) / (0.3 * p.coreWidth * p.fc * (p.area / p.coreArea - 1)),
      s2: (av * p.fyt) / (0.12 * p.coreWidth * p.fc),
      s3: Math.max(p.depth / 4, this.limits.minimumTieSpacing),
      s4: this.limits.maximumTieSpacing,
      endLength: Math.max(this.limits.endLength, 1.5 * p.depth),
    };
  }
}
