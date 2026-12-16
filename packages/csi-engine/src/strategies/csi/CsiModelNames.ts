/** Shared CSI defaults; original wall tags and explicitly configured names remain intact. */
export class CsiModelNames {
  static readonly rebar = 'ACERO_REFUERZO';
  static readonly grid = 'G1';
  static diaphragm(level: string): string {
    return `DIAFRAGMA_${level}`.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64);
  }
  static legacyReplacement(name: string): string {
    return name.replace(/^ALBA_3D_D_/i, 'DIAFRAGMA_')
      .replace(/^ALBA_3D_RIGID_ARM_/i, 'SOLERA_')
      .replace(/^ALBA_3D_LINTEL_/i, 'DINTEL_')
      .replace(/^ALBA_3D_SILL_/i, 'ALFEIZAR_')
      .replace(/^ALBA_SILL_RIGID_/i, 'ALFEIZAR_RIGIDO_')
      .replace(/^ALBA_SILL_LOWER_/i, 'ALFEIZAR_INFERIOR_')
      .replace(/^ALBA_REBAR$/i, CsiModelNames.rebar)
      .replace(/^ALBA_/i, '');
  }
}
