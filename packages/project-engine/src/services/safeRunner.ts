import type { SafeOperation } from './safePlan.js';

/** What SAFE answers every call with: its status code, 0 when it did it, and what it gives back through its arguments. */
export interface SafeResult { returnValue: number; outputs: object }
type Call<A extends unknown[]> = (...args: A) => Promise<SafeResult>;

/**
 * The part of SAFE's API (cSapModel of SAFEv1) the export uses, with its official names, order and arguments: what
 * `connectToSafe().SapModel` of csi-ts gives, kept to these calls so that the runner depends on nothing else.
 */
export interface SafeModelPort {
  InitializeNewModel: Call<[Units?: number]>;
  SetPresentUnits: Call<[Units: number]>;
  File: { NewBlank: Call<[]> };
  PropMaterial: {
    SetMaterial: Call<[Name: string, MatType: number]>;
    SetMPIsotropic: Call<[Name: string, E: number, U: number, A: number]>;
    SetWeightAndMass: Call<[Name: string, MyOption: number, Value: number]>;
    SetOConcrete_1: Call<[Name: string, Fc: number, IsLightweight: boolean, FcsFactor: number, SSType: number, SSHysType: number, StrainAtFc: number, StrainUltimate: number, FinalSlope: number]>;
  };
  PropArea: { SetSlab: Call<[Name: string, SlabType: number, ShellType: number, MatProp: string, Thickness: number]> };
  PropFrame: { SetRectangle: Call<[Name: string, MatProp: string, T3: number, T2: number]> };
  PropAreaSpring: { SetAreaSpringProp: Call<[Name: string, U1: number, U2: number, U3: number, NonlinearOption3: number]> };
  AreaObj: {
    AddByCoord: Call<[NumberPoints: number, X: number[], Y: number[], Z: number[], Name: string | null, PropName?: string, UserName?: string]>;
    SetOpening: Call<[Name: string, IsOpening: boolean]>;
    SetSpringAssignment: Call<[Name: string, SpringProp: string]>;
    SetLoadUniform: Call<[Name: string, LoadPat: string, Value: number, Dir: number, Replace?: boolean]>;
  };
  FrameObj: {
    AddByCoord: Call<[XI: number, YI: number, ZI: number, XJ: number, YJ: number, ZJ: number, Name: string | null, PropName?: string, UserName?: string]>;
    SetLoadDistributed: Call<[Name: string, LoadPat: string, MyType: number, Dir: number, Dist1: number, Dist2: number, Val1: number, Val2: number, CSys?: string, RelDist?: boolean, Replace?: boolean]>;
  };
  LoadPatterns: { Add: Call<[Name: string, MyType: number, SelfWTMultiplier?: number, AddAnalysisCase?: boolean]> };
  RespCombo: {
    Add: Call<[Name: string, ComboType: number]>;
    SetCaseList: Call<[Name: string, CNameType: number, CName: string, SF: number]>;
  };
}

/** SAFEv1 values the calls take. */
const KN_M_C = 6, CONCRETE = 2, WEIGHT_PER_VOLUME = 1, FOOTING = 6, SHELL_THICK = 2, LINEAR = 0, GRAVITY = 10, FORCE_PER_LENGTH = 1, LINEAR_ADDITIVE = 0, LOAD_CASE = 0;
/** The concrete's stress–strain curve as SAFE's own defaults for one: simple parabola, Takeda hysteresis. */
const CURVE = { simple: 1, takeda: 2, strainAtFc: 0.0022, ultimate: 0.0052, finalSlope: -0.1 } as const;
/** The plan's plane. */
const Z = 0;

type Handler<K extends SafeOperation['kind']> = (sap: SafeModelPort, operation: Extract<SafeOperation, { kind: K }>) => (() => Promise<SafeResult>)[];
type Handlers = { [K in SafeOperation['kind']]: Handler<K> };

/**
 * What each operation is in SAFE's calls, one entry per kind: the dispatch is this table, statically typed; nothing is
 * looked up by a name built at run time.
 */
const HANDLERS: Handlers = {
  'new-model': (sap) => [() => sap.InitializeNewModel(KN_M_C), () => sap.File.NewBlank(), () => sap.SetPresentUnits(KN_M_C)],
  material: (sap, { name, strength, modulus, poisson, thermal, unitWeight }) => [
    () => sap.PropMaterial.SetMaterial(name, CONCRETE),
    () => sap.PropMaterial.SetMPIsotropic(name, modulus, poisson, thermal),
    () => sap.PropMaterial.SetWeightAndMass(name, WEIGHT_PER_VOLUME, unitWeight),
    () => sap.PropMaterial.SetOConcrete_1(name, strength, false, 0, CURVE.simple, CURVE.takeda, CURVE.strainAtFc, CURVE.ultimate, CURVE.finalSlope),
  ],
  'slab-section': (sap, { name, material, thickness }) => [() => sap.PropArea.SetSlab(name, FOOTING, SHELL_THICK, material, thickness)],
  'frame-section': (sap, { name, material, depth, width }) => [() => sap.PropFrame.SetRectangle(name, material, depth, width)],
  'area-spring': (sap, { name, modulus }) => [() => sap.PropAreaSpring.SetAreaSpringProp(name, 0, 0, modulus, LINEAR)],
  area: (sap, { name, outline, section, spring }) => [
    () => sap.AreaObj.AddByCoord(outline.length, outline.map((p) => p.x), outline.map((p) => p.y), outline.map(() => Z), null, section, name),
    () => sap.AreaObj.SetSpringAssignment(name, spring),
  ],
  opening: (sap, { name, outline }) => [
    () => sap.AreaObj.AddByCoord(outline.length, outline.map((p) => p.x), outline.map((p) => p.y), outline.map(() => Z), null, 'None', name),
    () => sap.AreaObj.SetOpening(name, true),
  ],
  frame: (sap, { name, start, end, section }) => [() => sap.FrameObj.AddByCoord(start.x, start.y, Z, end.x, end.y, Z, null, section, name)],
  pattern: (sap, { name, type, selfWeight }) => [() => sap.LoadPatterns.Add(name, type, selfWeight, true)],
  'area-load': (sap, { area, pattern, value }) => [() => sap.AreaObj.SetLoadUniform(area, pattern, value, GRAVITY, false)],
  'frame-load': (sap, { frame, pattern, start, end }) => [() => sap.FrameObj.SetLoadDistributed(frame, pattern, FORCE_PER_LENGTH, GRAVITY, 0, 1, start, end, 'Global', true, false)],
  combination: (sap, { name, factors }) => [() => sap.RespCombo.Add(name, LINEAR_ADDITIVE), ...factors.map(({ pattern, factor }) => () => sap.RespCombo.SetCaseList(name, LOAD_CASE, pattern, factor))],
};

const handle = <K extends SafeOperation['kind']>(sap: SafeModelPort, operation: Extract<SafeOperation, { kind: K }>) => (HANDLERS[operation.kind] as Handler<K>)(sap, operation);
const label = (operation: SafeOperation) => 'name' in operation ? `${operation.kind} «${operation.name}»` : 'frame' in operation ? `${operation.kind} «${operation.frame}»` : 'area' in operation ? `${operation.kind} «${operation.area}»` : operation.kind;

/**
 * Runs the operations in order, each call of one before the next one starts, as SAFE's model takes them one at a time.
 * The first that SAFE answers with a status other than 0 stops the export and is said: what was done stays as it is.
 */
export async function runSafeOperations(sap: SafeModelPort, operations: readonly SafeOperation[], progress?: (done: number, total: number) => void): Promise<void> {
  for (const [index, operation] of operations.entries()) {
    // Each call is made only once the one before it answered.
    for (const call of handle(sap, operation)) {
      const { returnValue } = await call();
      if (returnValue !== 0) throw new Error(`SAFE no aceptó ${label(operation)} (código ${returnValue}).`);
    }
    progress?.(index + 1, operations.length);
  }
}
