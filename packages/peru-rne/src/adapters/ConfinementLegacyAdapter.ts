import {
  Confinement,
  type ConfinementColumnInput,
} from "../numeric/Confinement.js";
import { units } from "@app-alba/engineering-units";
import { assertPositive } from "../numeric/validation.js";
export interface ConfinementColumnRequirementInput {
  shearKN: number;
  tensionKN: number;
  compressionKN: number;
  fcMPa: number;
  fyMPa: number;
  friction: number;
  widthMm: number;
  wallThicknessMm: number;
  depthMm: number;
  coverMm: number;
  transverseWall: boolean;
  cracked: boolean;
}

/** Compatibility boundary for the historical kN, kN-m, mm, MPa contract. New code can use the numeric Confinement kernel. */
export class E070ConfinementDesign2006 {
  private readonly core = new Confinement({
    minimumDepth: 150,
    minimumSteelArea: (4 * Math.PI * 8 ** 2) / 4,
    minimumTieSpacing: 50,
    maximumTieSpacing: 100,
    endLength: 450,
  });
  private input(p: ConfinementColumnRequirementInput): ConfinementColumnInput {
    return {
      shear: units.convert(p.shearKN, "kN", "N"),
      tension: units.convert(p.tensionKN, "kN", "N"),
      compression: units.convert(p.compressionKN, "kN", "N"),
      fc: p.fcMPa,
      fy: p.fyMPa,
      friction: p.friction,
      area: p.widthMm * p.depthMm,
      coreArea: (p.widthMm - 2 * p.coverMm) * (p.depthMm - 2 * p.coverMm),
      wallThickness: p.wallThicknessMm,
      transverseWall: p.transverseWall,
      cracked: p.cracked,
    };
  }
  columnActions(i: {
    vmKN: number;
    ultimateMomentKNm: number;
    heightMm: number;
    wallLengthMm: number;
    largestPanelMm: number;
    columnCount: number;
    gravityKN: number;
    position: "edge" | "interior";
    cracked: boolean;
  }) {
    for (const n of [i.vmKN, i.heightMm, i.wallLengthMm, i.largestPanelMm])
      assertPositive(n, "wall input");
    const a = this.core.columnActions({
      vm: units.convert(i.vmKN, "kN", "N"),
      ultimateMoment: units.convert(i.ultimateMomentKNm, "kN-m", "N-mm"),
      height: i.heightMm,
      wallLength: i.wallLengthMm,
      largestPanel: i.largestPanelMm,
      columnCount: i.columnCount,
      gravity: units.convert(i.gravityKN, "kN", "N"),
      position: i.position,
      cracked: i.cracked,
    });
    return {
      shearKN: units.convert(a.shear, "N", "kN"),
      tensionKN: units.convert(a.tension, "N", "kN"),
      compressionKN: units.convert(a.compression, "N", "kN"),
    };
  }
  columnRequirements(p: ConfinementColumnRequirementInput) {
    const r = this.core.columnRequirements(this.input(p));
    return {
      requiredSteelMm2: r.requiredSteel,
      minimumConcreteAreaMm2: r.minimumConcreteArea,
      coreAreaMm2: r.coreArea,
    };
  }
  columnCompressionCapacityKN(
    fc: number,
    fy: number,
    coreArea: number,
    steelArea: number,
    transverseWall: boolean,
  ) {
    return units.convert(
      this.core.columnCompressionCapacity(
        fc,
        fy,
        coreArea,
        steelArea,
        transverseWall,
      ),
      "N",
      "kN",
    );
  }
  columnShearCapacityKN(fc: number, area: number) {
    return units.convert(this.core.columnShearCapacity(fc, area), "N", "kN");
  }
  columnSteelCapacityChecks(
    p: ConfinementColumnRequirementInput,
    provided: number,
  ) {
    const r = this.core.columnSteelCapacityChecks(this.input(p), provided);
    return {
      combinedRequiredMm2: r.combinedRequired,
      minimumRequiredMm2: r.minimumRequired,
    };
  }
  soleraTensionKN(v: number, lm: number, L: number) {
    return units.convert(
      this.core.soleraTension(units.convert(v, "kN", "N"), lm, L),
      "N",
      "kN",
    );
  }
  requiredSoleraSteelMm2(t: number, fc: number, area: number, fy: number) {
    return this.core.requiredSoleraSteel(
      units.convert(t, "kN", "N"),
      fc,
      area,
      fy,
    );
  }
  confinedTieLimits(p: {
    fcMPa: number;
    fytMPa: number;
    areaMm2: number;
    coreAreaMm2: number;
    coreWidthMm: number;
    depthMm: number;
    legAreaMm2: number;
  }) {
    const r = this.core.confinedTieLimits({
      fc: p.fcMPa,
      fyt: p.fytMPa,
      area: p.areaMm2,
      coreArea: p.coreAreaMm2,
      coreWidth: p.coreWidthMm,
      depth: p.depthMm,
      legArea: p.legAreaMm2,
    });
    return { maximumSpacingMm: r.maximumSpacing, endLengthMm: r.endLength };
  }
}
