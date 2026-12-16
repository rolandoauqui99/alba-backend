import type { ProjectModelingConfiguration } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';
import type { NumberFormatSettings } from '@app-alba/engineering-units';
import {resolveSlabReference} from '@app-alba/building-analysis/slab-reference';
import {buildingLevelDimensions} from '@app-alba/analysis-core/analysis/mass/BuildingLevelDimensions';
import { sillHeightsAreValid, type SectionPlacement } from '@app-alba/analysis-core';
import { basename, dirname, extname, join } from 'node:path';
import { units } from '@app-alba/engineering-units';
import type { ForceLengthUnits } from '@app-alba/engineering-units';
import type { LayerReference } from '@app-alba/layers';
import { e030Edition, e070_2006, type E030Edition, type StructuralSystem } from '@app-alba/peru-rne';
import type { AutoCadSelectorInput, BuildingVerificationInput } from '@app-alba/building-analysis';
import type { ElasticMaterial } from '@app-alba/structural-core';
import type { StaticSeismicOptions } from '@app-alba/structural-core/seismic/StaticSeismicLoadService';
import type { ProjectAnalysisOptions, ProjectModelOptions } from './ProjectAnalysisOptions.js';
/** Building-level settings edited by an application; everything else follows the project workflow defaults. */
export interface BuildingProjectSettings {
    /** Preserve a reference already established by the project import boundary. */
    coordinateSystem?: 'local-plan';
    id: string;
    building: BuildingVerificationInput;
    /** Elastic properties in kN/m²; unit weights come from building.specificWeights. */
    wallMaterial: ElasticMaterial;
    lintelMaterial: ElasticMaterial;
    seismic: {
        level: 'moderate' | 'severe';
        /** R of the masonry analysis, before Ia and Ip; omitted, E.070's for the level. */
        reductionFactor?: number;
        /** Adopted E.030 irregularity factors Ia and Ip. */
        irregularityHeightFactor: number;
        irregularityPlanFactor: number;
        accidentalTorsion: boolean;
        /** Accidental eccentricity over the plan dimension; omitted, E.030's 0.05. */
        accidentalEccentricityRatio?: number;
        /** Omitted: static only. The modal analysis complements it, which gives its minimum base shear. */
        method?: 'static' | 'modal-spectral';
        /** dampingRatio: of the CQC, a fraction of critical; omitted, E.030's 0.05. */
        modal?: { numberOfModes?: number; combination?: import('@app-alba/structural-core/domain/ModalSpectral').ModalCombination; dampingRatio?: number };
        rigidity?:import('@app-alba/structural-core/seismic/CenterOfRigidityService').WallRigidityOptions;
        /**
         * The adopted E.030 system of each direction (22.1). Absent, or masonry in both: the E.070 analysis as it
         * always was (R of the earthquake level, one period).
         */
        structuralSystems?: { x: StructuralSystem; y: StructuralSystem };
        /** The combinations of the seismic cases the engineer defined, written with them to ETABS and SAP2000. */
        combinations?: readonly import('@app-alba/structural-core/seismic/SeismicTorsionService').SeismicResultCombination[];
        /**
         * The analysis cases to run, as in SAP2000: static linear ones, each the load patterns it applies (SX, SY, and
         * TX, TY, the accidental torsion of each, where it is considered) with their factors; and response spectrum ones,
         * each of a direction with its own accidental eccentricity, a ratio of the plan. Unset: each pattern alone, and the modal
         * method's one per direction.
         */
        cases?: readonly SeismicAnalysisCase[];
        /**
         * The load patterns the static cases apply: the earthquake of a direction, or its accidental torsion with its own
         * eccentricity. Unset: SX and SY, and TX and TY as accidentalTorsion says.
         */
        patterns?: readonly import('@app-alba/structural-core/seismic/SeismicTorsionService').SeismicLoadPattern[];
    };
    /** How flanges and transformed columns are laid across each wall; 'adjacent' by default. */
    sectionPlacement?: SectionPlacement;
    transverseLengthFormula?: import('../adapters/TransverseLengthFormula.js').TransverseLengthFormula;
    /** How documents write numbers; it changes no calculated value. */
    numberFormat?: NumberFormatSettings;
    /**
     * The engineer's structural axes, by the coordinate each is fixed at: x for those along y, y for those along x.
     * Model coordinates, metres. Absent, ETABS and SAP2000 draw their grid along the walls.
     */
    grids?: { x: readonly { at: number; label: string }[]; y: readonly { at: number; label: string }[] };
    /** Section properties of the walls in the model. */
    wallSections?: BuildingWallSections;
    /** The slab analysed with each lintel; none by default. */
    lintelSlab?: import('./ProjectAnalysisOptions.js').LintelSlabOption;
    /** The window sills built with the walls, by handle; the others are isolated from them by joints, as E.070 asks. */
    integratedSills?: readonly string[];
    /** The stairs that are part of the structure, resting on walls by handle; the others are only their weight. */
    stairs?: readonly import('../sources/AutoCadSpatialModelSource.js').SourceStairInput[];
    outputDirectory: string;
    /** The file each CSI engine saves its model to, folder and name as the engineer chose; absent, named after the project in the output directory. */
    models?: { etabs?: string; sap2000?: string };
    /** Units of reports, tables and CAD annotations; the model itself stays in kN–m. */
    reportUnits: ForceLengthUnits;
    documents: {
        workbook: boolean;
        wallTransformationWord: boolean;
        drawSections: boolean;
        drawTributary: boolean;
    };
}
export interface BuildingWallSections {
    /** effective: section area times its shape factor; gross: L*t of the physical wall. */
    inPlaneShearArea: 'effective' | 'gross';
    /** factor: the in-plane inertia times weakAxisFactor; section: that of the section about the axis. */
    weakAxisInertia: 'factor' | 'section';
    /** factor: the in-plane area times weakAxisFactor; effective: A*k about the axis; gross: L*t. */
    weakAxisShearArea: 'factor' | 'effective' | 'gross';
    weakAxisFactor: number;
    /** Absent, by the factor: the same as projects saved before this choice existed. */
    torsion?: 'factor' | 'section';
    /** How the walls are modelled; absent, as equivalent frames. */
    representation?: 'equivalent-frame' | 'shell';
    /** The largest side of a wall's shells, m; absent, 0.5. */
    meshSize?: number;
}

function buildingWallModeling(sections: BuildingWallSections): ProjectModelingConfiguration {
    return {
        ...(sections.representation ? { wallRepresentation: sections.representation } : {}),
        ...(sections.meshSize !== undefined ? { shellMeshSize: sections.meshSize } : {}),
        outOfPlaneStiffnessRatio: sections.weakAxisFactor,
        wallSections: {
            inPlaneShearArea: sections.inPlaneShearArea,
            additional: {
                outOfPlaneInertia: sections.weakAxisInertia === 'section' ? 'section' : 'residual',
                outOfPlaneShearArea: sections.weakAxisShearArea === 'factor' ? 'residual' : sections.weakAxisShearArea,
                ...(sections.torsion === 'section' ? { torsion: 'section' as const } : {}),
            },
        },
    };
}

/**
 * The grid ETABS and SAP2000 draw: the engineer's axes where a direction has them, else one line along each wall's
 * axis in that direction. Lines closer than the contact tolerance are one, as walls that close are one joint.
 */
function referenceGrid(grids: BuildingProjectSettings['grids'], tolerance: number): NonNullable<ProjectModelOptions['etabs']>['grid'] {
    const lines = (axis: readonly { at: number; label: string }[] | undefined) => axis?.length ? { at: axis.map((line) => line.at), labels: axis.map((line) => line.label) } : undefined;
    const x = lines(grids?.x), y = lines(grids?.y);
    return { automatic: 'wall-axes', tolerance, ...(x ? { x: x.at, xLabels: x.labels } : {}), ...(y ? { y: y.at, yLabels: y.labels } : {}) };
}

/** Maps only model geometry/materials and optional model drawings; no normative seismic evaluation. */
export function buildingProjectModelOptions(settings: Omit<BuildingProjectSettings, 'seismic'>): ProjectModelOptions {
    const { outputDirectory, documents } = settings;
    const building=resolveSlabReference(settings.building);
    const floor = building.typicalFloor, contactTolerance = floor.contactTolerance ?? 1e-3;
    if (floor.sources.sills && !sillHeightsAreValid(floor))
        throw new Error('Define alturas positivas para los alféizares.');
    if (!settings.id.trim())
        throw new Error('El proyecto requiere un nombre.');
    if (!floor.sources.columns)
        throw new Error('Define la capa de columnas de confinamiento.');
    return { id: settings.id, outputDirectory, reportUnits: settings.reportUnits,
        ...(settings.numberFormat ? { numberFormat: settings.numberFormat } : {}),
        ...(settings.wallSections ? { modeling: buildingWallModeling(settings.wallSections) } : {}),
        documents: {
            wallTransformation: {
                enabled: documents.wallTransformationWord,
                filePath: join(outputDirectory, `${settings.id}-seccion-transformada.docx`),
                title: 'Procedimiento de secciones transformadas',
                includeFigures: true,
                overwrite: true,
            },
        },
        geometry: {
            drawingLengthUnit: building.drawingLengthUnit ?? 'm',
            layers: {
                wallsX: singleLayer(floor.sources.wallsX, 'Muros X'),
                wallsY: singleLayer(floor.sources.wallsY, 'Muros Y'),
                lintels: singleLayer(floor.sources.lintels, 'Dinteles'),
                columns: singleLayer(floor.sources.columns, 'Columnas'),
                ...(floor.sources.sills ? { sills: singleLayer(floor.sources.sills, 'Alféizares') } : {}),
                ...(floor.sources.slabs ? { slabs: singleLayer(floor.sources.slabs, 'Losas') } : {}),
                ...(floor.sources.frameColumns ? { frameColumns: singleLayer(floor.sources.frameColumns, 'Columnas de pórtico') } : {}),
                ...(floor.sources.beams ? { beams: singleLayer(floor.sources.beams, 'Vigas') } : {}),
                ...(floor.sources.braces ? { braces: singleLayer(floor.sources.braces, 'Arriostres') } : {}),
            },
            levels: building.levels,
            ...(building.objectLevels ? { objectLevels: building.objectLevels } : {}),
            ...(floor.slabAssignments?{slabAssignments:floor.slabAssignments}:{}),
            baseElevation: 0,
            slab: { ...floor.slab, thickness: building.slabThickness },
            plasterThickness: floor.plasterThickness,
            lintel: { depths: floor.lintelDepths ?? {}, ...(settings.lintelSlab ? { slab: settings.lintelSlab } : {}) },
            ...(floor.sources.sills ? { sill: { ...(floor.sillHeight !== undefined ? { height: floor.sillHeight } : {}), ...(floor.sillHeights ? { heights: floor.sillHeights } : {}),
                ...(settings.integratedSills?.length ? { integrated: settings.integratedSills } : {}) } } : {}),
            ...(settings.stairs?.length ? { stairs: settings.stairs } : {}),
            solera: {},
            placement: { origin: { x: 0, y: 0, z: 0 }, ...(settings.coordinateSystem === 'local-plan' ? {sourceOrigin: {x: 0, y: 0, z: 0}} : {}) },
            ...(settings.sectionPlacement ? { sectionPlacement: settings.sectionPlacement } : {}),
            ...(settings.transverseLengthFormula ? {transverseLengthFormula:settings.transverseLengthFormula} : {}),
            contactTolerance,
            closureTolerance: floor.closureTolerance ?? 0.25,
        },
        materials: {
            masonry: { ...settings.wallMaterial, weightPerVolume: building.specificWeights.masonry },
            concrete: { ...settings.lintelMaterial, weightPerVolume: building.specificWeights.concrete },
            specificWeights: building.specificWeights,
            ...(building.frames ? { frames: Object.fromEntries(Object.entries(building.frames).map(([handle, own]) => [handle, {
                ...(own.section ? { section: own.section } : {}), ...(own.material ? { material: { ...own.material.elastic, weightPerVolume: own.material.specificWeight } } : {}) }])) } : {}),
            ...(building.objectMaterials ? { objects: Object.fromEntries(Object.entries(building.objectMaterials).map(([handle, material]) => [handle, { ...material.elastic, weightPerVolume: material.specificWeight }])) } : {}),
        },
        drawings: {
            sections: {
                enabled: documents.drawSections,
                presentation: 'plan',
                x: { layer: { name: 'ALBA_SECCIONES_X' }, offsetX: 0, offsetY: -25 },
                y: { layer: { name: 'ALBA_SECCIONES_Y' }, offsetX: 20, offsetY: -25 },
            },
            tributary: { enabled: documents.drawTributary, options: { position: { offsetX: 20, offsetY: 0 } } },
        },
        etabs: { ...(settings.models?.etabs ? { modelPath: settings.models.etabs } : {}), results: { detailed: true }, grid: referenceGrid(settings.grids, contactTolerance) },
    };
}
/** Extends model settings with mass, seismic parameters and analysis reports. */
export function buildingProjectOptions(settings: BuildingProjectSettings): ProjectAnalysisOptions {
    const model = buildingProjectModelOptions(settings);
    const { outputDirectory, documents } = settings, building=resolveSlabReference(settings.building), floor=building.typicalFloor;
    const seismic = resolveStaticSeismic(building, settings.seismic);
    const fm = building.masonryStrengthMpa ?? e070_2006.materials.table9Properties(building.masonryUnit.table9Unit).masonryCompressiveStrengthMpa;
    // Each engine's reports beside its model; SAP2000's grid file too, under the model's name.
    const sap2000 = settings.models?.sap2000 ?? join(outputDirectory, `${settings.id}.sdb`);
    const etabsFolder = settings.models?.etabs ? dirname(settings.models.etabs) : outputDirectory;
    return { ...model, intermediateDirectory: join(outputDirectory, 'csv'), etabsReportsDirectory: join(etabsFolder, 'etabs'),
        sap2000: { modelPath: sap2000, gridFilePath: join(dirname(sap2000), `${basename(sap2000, extname(sap2000))}-ejes.s2k`), reportsDirectory: join(dirname(sap2000), 'sap2000') },
        reports: documents.workbook ? { format: 'xlsx', excelFilePath: join(outputDirectory, `${settings.id}.xlsx`) } : { format: 'csv' },
        metering: {
            liveLoadPerArea: floor.liveLoadPerArea,
            seismicLiveLoadFactor: building.seismicLiveLoadFactor,
            roof: {
                liveLoadPerArea: building.roof?.liveLoadPerArea ?? floor.liveLoadPerArea,
                seismicLiveLoadFactor: building.seismicLiveLoadFactor,
                ...(building.roof?.parapets ? { parapets: building.roof.parapets } : {}),
            },
            axial: {
                enabled: true,
                roofLiveLoadPerArea: building.roof?.liveLoadPerArea ?? 0,
                fm: units.convert(fm, 'MPa', 'kPa'),
                ...(building.roof?.areaWeights ? { roofAreaWeights: building.roof.areaWeights } : {}),
            },
            includePlaster: building.includePlaster ?? true,
            includeBondBeams: building.includeBondBeams ?? true,
            ...(building.areaWeights ? { areaWeights: building.areaWeights } : {}),
            ...(building.wallCoatings ? { wallCoatings: building.wallCoatings } : {}),
        },
        seismic,
    };
}
/** An analysis case to run: a static linear one, its load patterns with their factors, or a response spectrum one. */
export type SeismicAnalysisCase =
    | { id: string; type: 'static'; patterns: readonly { pattern: string; factor: number }[] }
    | { id: string; type: 'spectrum'; direction: 'x' | 'y'; eccentricity: number };

/** E.030 static parameters from the declared site, use and building height (Z, U, S, T, C, R). */
export function resolveStaticSeismic(building: BuildingVerificationInput, options: BuildingProjectSettings['seismic']): StaticSeismicOptions {
    const parameters = building.seismicParameters, e030 = e030Edition(parameters.edition);
    const site = e030.hazard.siteParameters(parameters.zone, parameters.soilProfile, parameters.vs30Mps);
    if (site.soilFactor === null || site.tpSeconds === null || site.tlSeconds === null) {
        throw new Error('La configuración de suelo requiere un estudio específico de respuesta de sitio.');
    }
    const height = buildingLevelDimensions(building.levels,building.slabThickness).at(-1)!.elevation;
    const periodSeconds = e030.staticAnalysis.approximatePeriod(height, 'masonryDualOrWalls');
    const directions = systemDirections(e030, options, height, site.tpSeconds, site.tlSeconds);
    // The response spectrum cases to run; without the cases given, the modal method's one per direction.
    const spectral = options.cases ? options.cases.flatMap(item => item.type === 'spectrum' ? [{ id: item.id, direction: item.direction, eccentricity: item.eccentricity }] : [])
        : options.method === 'modal-spectral' ? (['x', 'y'] as const).map(direction => ({ id: `D${direction.toUpperCase()}`, direction,
            eccentricity: options.accidentalTorsion ? options.accidentalEccentricityRatio ?? 0.05 : 0 })) : [];
    return {
        edition: parameters.edition,
        level: options.level,
        zoneFactor: e030.hazard.zoneFactor(parameters.zone),
        useFactor: e030.buildings.useFactor({ category: parameters.category, seismicZone: parameters.zone, baseIsolated: parameters.baseIsolated ?? false }),
        soilFactor: site.soilFactor,
        amplificationFactor: e030.hazard.staticAmplificationFactor(periodSeconds, site.tpSeconds, site.tlSeconds),
        reductionFactor: options.reductionFactor ?? e070_2006.analysis.responseReductionFactor(options.level),
        ...(directions ? { directions } : {}),
        irregularityHeightFactor: options.irregularityHeightFactor,
        irregularityPlanFactor: options.irregularityPlanFactor,
        periodSeconds,
        caseNames: { x: 'SX', y: 'SY' },
        ...(spectral.length ? { modal: { zone: parameters.zone, soilProfile: parameters.soilProfile, ...(parameters.vs30Mps === undefined ? {} : { vs30Mps: parameters.vs30Mps }), combination: options.modal?.combination ?? 'CQC', cases: spectral,
            ...(options.modal?.numberOfModes ? { numberOfModes: options.modal.numberOfModes } : {}),
            ...(options.modal?.dampingRatio === undefined ? {} : { dampingRatio: options.modal.dampingRatio }) } } : {}),
        torsion: {
            rigidity: options.rigidity ?? { endCondition: 'cantilever' },
            accidental: { enabled: options.accidentalTorsion, ratio: options.accidentalEccentricityRatio ?? 0.05 },
            ...(options.patterns ? { patterns: options.patterns } : {}),
            ...(options.cases ? { staticCases: options.cases.flatMap(item => item.type === 'static' ? [{ id: item.id, patterns: item.patterns }] : []) } : {}),
            ...(options.combinations?.length ? { combinations: options.combinations } : {}),
        },
    };
}
/**
 * Each direction with the R0, CT and C of its own system (E.030 22.1, Table 10, 36.1); undefined for a masonry
 * building, whose analysis stays E.070's. The moderate earthquake is E.070's alone: a direction of another system
 * is analysed for the design earthquake, and asking it for the moderate one is refused, not converted.
 */
function systemDirections(e030: E030Edition, options: BuildingProjectSettings['seismic'], height: number, tp: number, tl: number): StaticSeismicOptions['directions'] {
    const systems = options.structuralSystems;
    if (!systems || (systems.x === 'masonry' && systems.y === 'masonry')) return undefined;
    if (options.level === 'moderate') throw new Error('El sismo moderado es de la E.070 (albañilería). Con un sistema de otro material en alguna dirección, analiza el sismo severo (de diseño E.030).');
    const direction = (system: StructuralSystem) => {
        const parameters = e030.systems.directionSystemParameters(system);
        const periodSeconds = e030.staticAnalysis.approximatePeriod(height, parameters.periodSystem);
        return { system, r0: parameters.r0, periodSeconds, amplificationFactor: e030.hazard.staticAmplificationFactor(periodSeconds, tp, tl) };
    };
    return { x: direction(systems.x), y: direction(systems.y) };
}
function singleLayer(source: AutoCadSelectorInput | undefined, role: string): LayerReference {
    if (!source || source.type !== 'layer' || source.values.length !== 1) {
        throw new Error(`${role}: el análisis del proyecto requiere exactamente una capa.`);
    }
    return source.values[0]!;
}
