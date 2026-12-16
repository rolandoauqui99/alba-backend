/** A response spectrum function as CSI takes it: Sa/g at each period, and the damping it is for. */
export interface CsiSpectrumFunction { name: string; periods: readonly number[]; values: readonly number[]; damping: number }

/** What the modal and response spectrum cases need that ETABS and SAP2000 do differently. */
export interface CsiModalBackend {
  /** The API functions each product must have for them, checked before a model is replaced. */
  readonly requirements: readonly { api: string; method: string }[];
  /** The mass of the analysis only the joint masses assigned: neither the elements' own nor any load's. */
  defineMassSource(): Promise<void>;
  defineSpectrumFunctions(functions: readonly CsiSpectrumFunction[]): Promise<void>;
  /** The modes of a spectral case combined by CQC with the damping given; refused where the product cannot. */
  combineModes(caseId: string, damping: number): Promise<void>;
}

/** The functions both products share for the modal and response spectrum cases and their results. */
export const SHARED_MODAL_METHODS = [
  { api: 'cPointObj', method: 'SetMass' },
  { api: 'cCaseModalEigen', method: 'SetCase' }, { api: 'cCaseModalEigen', method: 'SetNumberModes' },
  { api: 'cCaseResponseSpectrum', method: 'SetCase' }, { api: 'cCaseResponseSpectrum', method: 'SetLoads' },
  { api: 'cCaseResponseSpectrum', method: 'SetModalCase' }, { api: 'cCaseResponseSpectrum', method: 'SetEccentricity' },
  { api: 'cCaseResponseSpectrum', method: 'GetModalComb' }, { api: 'cCaseResponseSpectrum', method: 'GetDampConstant' },
  { api: 'cAnalysisResults', method: 'ModalPeriod' }, { api: 'cAnalysisResults', method: 'ModalParticipatingMassRatios' },
] as const;

/** CQC in CSI's numbering of the modal combinations. */
export const CQC = 1;
