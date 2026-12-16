/** The structural engines a project can be analysed with; all receive the same model, properties and loads. */
export const STRUCTURAL_ENGINES = ['opensees', 'etabs', 'sap2000', 'simplified'] as const;
export type StructuralEngine = (typeof STRUCTURAL_ENGINES)[number];
/** The engines that save a model file of their own, and the extension of that file. */
export const CSI_MODEL_FILES = { etabs: { name: 'Modelo de ETABS', extension: 'edb' }, sap2000: { name: 'Modelo de SAP2000', extension: 'sdb' } } as const;
export type CsiEngine = keyof typeof CSI_MODEL_FILES;
/** The CSI programs the application opens: the two that analyse, and SAFE, where the foundation is exported. */
export const CSI_PROGRAMS = ['etabs', 'sap2000', 'safe'] as const;
export type CsiProgram = (typeof CSI_PROGRAMS)[number];
/** How each engine is named to the engineer; results of other engines keep their id. */
export const ENGINE_LABELS: Readonly<Record<string, string>> = { opensees: 'OpenSees', etabs: 'ETABS', sap2000: 'SAP2000', simplified: 'Simplificado (E.070)' };
