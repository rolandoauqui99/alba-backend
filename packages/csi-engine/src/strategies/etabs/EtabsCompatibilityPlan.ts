import { requireEtabsCapabilities, type EtabsClient, type EtabsMethodRequirement } from 'csi-ts';

/** Validate the complete workflow before InitializeNewModel/NewBlank can discard a model. */
export function preflightEtabsStaticAnalysis(client: EtabsClient, save: boolean, displayUnits: boolean, grid = false, product: 'etabs' | 'sap2000' = 'etabs'): void {
  preflight(client, save, displayUnits, grid, true, product);
}

export function preflightEtabsModeling(client: EtabsClient, save: boolean, displayUnits: boolean, grid = false, product: 'etabs' | 'sap2000' = 'etabs'): void {
  preflight(client, save, displayUnits, grid, false, product);
}

function preflight(client: EtabsClient, save: boolean, displayUnits: boolean, grid: boolean, analysis: boolean, product: 'etabs' | 'sap2000'): void {
  const methods: Record<string, string[]> = {
    cSapModel: ['InitializeNewModel', 'SetPresentUnits', 'GetModelIsLocked', 'SetModelIsLocked'],
    cFile: ['NewBlank'], cStory: ['SetStories_2'],
    cPropMaterial: ['SetMaterial', 'SetMPIsotropic', 'SetWeightAndMass', 'SetOConcrete', 'GetNameList'],
    cPointObj: ['AddCartesian', 'SetRestraint', 'SetDiaphragm'],
    cFrameObj: ['AddByPoint', 'SetPier', 'SetLocalAxes', 'SetReleases', 'SetEndLengthOffset'],
    cPropFrame: ['SetGeneral', 'SetModifiers', 'SetRectangle', 'SetRebarBeam', 'SetRebarColumn', 'GetTypeRebar'],
    cPropRebar: ['GetNameList'], cPierLabel: ['SetPier'], cDiaphragm: ['SetDiaphragm'],
    cView: ['RefreshView'],
  };
  if (product === 'sap2000') {
    delete methods.cStory; delete methods.cPierLabel; delete methods.cDiaphragm;
    methods.cPointObj = methods.cPointObj!.filter(method => method !== 'SetDiaphragm').concat('SetConstraint', 'GetConstraint');
    methods.cFrameObj = methods.cFrameObj!.filter(method => method !== 'SetPier');
    methods.cConstraint = ['SetDiaphragm', 'GetDiaphragm'];
    methods.cGroup = ['SetGroup']; methods.cFrameObj.push('SetGroupAssign');
  }
  if (analysis) {
    methods.cAnalyze = ['RunAnalysis', 'GetRunCaseFlag', 'SetRunCaseFlag', 'DeleteResults', 'GetCaseStatus'];
    methods.cAnalysisResultsSetup = ['DeselectAllCasesAndCombosForOutput', 'SetCaseSelectedForOutput'];
    methods.cAnalysisResults = ['BaseReact', 'JointDispl', 'FrameForce'];
  }
  if (save) methods.cFile!.push('Save');
  if (displayUnits && product === 'etabs') methods.cSapModel!.push('SetPresentUnits_2');
  if (grid && product === 'etabs') {
    methods.cGridSys = ['SetGridSys', 'GetGridSysCartesian'];
    methods.cDatabaseTables = ['GetAllFieldsInTable', 'GetTableForEditingArray', 'SetTableForEditingArray', 'ApplyEditedTables'];
  }
  if (grid && product === 'sap2000') { methods.cFile!.push('OpenFile'); methods.cCoordSys = ['GetCoordSys_2']; }
  const requirements: EtabsMethodRequirement[] = Object.entries(methods)
    .flatMap(([api, names]) => names.map((method) => ({ api, method })));
  requireEtabsCapabilities(client, requirements);
}
