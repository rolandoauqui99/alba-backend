import type {BuildingLoadPreparation} from '@app-alba/structural-core/axial/BuildingLoadPreparation';
import {loadBuildingPlan,buildingSupports,planPoints} from './buildingGeometry.js';
import {resolveSeismicParameters,e070Zone} from './buildingSeismicParameters.js';
import {weightComponentNames} from '@app-alba/structural-core/metering/WallWeightAggregation';
import {slabPanelId,slabTributaryResolver,orphanSlabAssignments} from '@app-alba/analysis-core/analysis/tributary/SlabPanelAssignments';
import {resolveSlabReference} from './SlabReferencePolicy.js';
import {BUILDING_VERIFICATION_RESULT_VERSION} from './resultVersion.js';
import { resolveBuildingAreaLoads } from "@app-alba/structural-core";
import { specificWeightByObject, sillHeightFields, sillHeightsAreValid, lintelDepthsAreValid } from "@app-alba/analysis-core";
import { nonMasonryHandles, objectWeights, placaFactors } from "./ObjectMaterials.js";
import { frameSupports } from "./buildingGeometry.js";
import { frameWeights } from "./ObjectMaterials.js";
import {
  BuildingWeightService,
  TributaryAreaService,
  wallOwnedFloorGeometry,
  planOutlineArea,
  type GeometryQuery,
} from "@app-alba/analysis-core";
import {
  AxialLoadService,
  axialWallLengths,
  parapetContributions,
  addRoofPermanentLoads,
} from "@app-alba/structural-core/axial/AxialLoadService";
import { e070_2006 } from "@app-alba/peru-rne";
import { units } from "@app-alba/engineering-units";
import type {
  BuildingVerificationInput,
  BuildingVerificationResult,
  WallAxialVerification,
} from "./types.js";
/** Source/application adapter only. Metrado and verification are shared with the project workflow. */
export class AutoCadBuildingVerificationService {
  static async calculate(
    source: GeometryQuery,
    input: BuildingVerificationInput,
  ): Promise<BuildingVerificationResult> {
    return (await this.prepare(source,input)).result;
  }
  static async prepare(source:GeometryQuery,input:BuildingVerificationInput,includeStructuring=true,verifyAxial=true):Promise<{result:BuildingVerificationResult;preparation:BuildingLoadPreparation}> {
    validateInput(input);
    const floor=input.typicalFloor;
    const {query,sources,raw,columns}=await loadBuildingPlan(source,input);
    input=resolveSlabReference(input,new Set(raw.geometry.slabs.map(slab=>slabPanelId(slab.geometry.points))));
    const rawTributary = TributaryAreaService.analyzeGeometry(raw.sourceGeometry, {
        slabBehavior:slabTributaryResolver(floor.slab,input.slabThickness,floor.slabAssignments),
        ...(floor.closureTolerance !== undefined
          ? { closureTolerance: floor.closureTolerance }
          : {}),
      });
    if (
      !rawTributary.slabs.length ||
      rawTributary.slabs.some(
        (s) => Math.abs(s.unassignedArea) > Math.max(1e-8, s.slabArea * 1e-6),
      )
    )
      throw new Error(
        "Las áreas tributarias no cubren las losas seleccionadas.",
      );
    const prepared = wallOwnedFloorGeometry(
        raw,
        rawTributary,
        floor.contactTolerance ?? 1e-3,
      ),
      { loaded, tributary } = prepared;
    const supports=buildingSupports(loaded),placas=placaFactors(input);
    const seismicParameters = resolveSeismicParameters(input),
      masonryProperties = e070_2006.materials.table9Properties(
        input.masonryUnit.table9Unit,
      ),
      fm =
        input.masonryStrengthMpa ??
        masonryProperties.masonryCompressiveStrengthMpa;
    const building = {
      levels: input.levels.map((level) => ({
        id: level.id,
        wallHeight: level.wallHeight,
        ...(level.elevation===undefined?{}:{elevation:level.elevation}),
        ...(level.bondBeamDepth===undefined?{}:{bondBeamDepth:level.bondBeamDepth}),
        sources,
        liveLoadPerArea: floor.liveLoadPerArea,
        lintelDepths: floor.lintelDepths ?? {},
        ...sillHeightFields(floor),
        plasterThickness: floor.plasterThickness,
        slab: floor.slab,
        ...(floor.slabAssignments?{slabAssignments:floor.slabAssignments}:{}),
        ...(floor.closureTolerance !== undefined
          ? { closureTolerance: floor.closureTolerance }
          : {}),
      })),
      slabThickness: input.slabThickness,
      specificWeights: { ...input.specificWeights, masonry: specificWeightByObject(input.specificWeights.masonry, objectWeights(input.objectMaterials)) },
      ...(raw.geometry.frames?.length ? { frameMembers: frameWeights(raw.geometry.frames, input) } : {}),
      ...(input.openings ? { openings: input.openings } : {}),
      ...(input.stairs?.length ? { stairs: input.stairs } : {}),
      ...(input.objectLevels ? { objectLevels: input.objectLevels } : {}),
      ...(input.objectMaterials ? { wallsWithoutBondBeam: [...nonMasonryHandles(input.objectMaterials)] } : {}),
      metering: {
        type: "seismic" as const,
        alpha: input.seismicLiveLoadFactor,
      },
      ...(input.areaWeights ? { areaWeights: input.areaWeights } : {}),
      ...(input.wallCoatings ? { wallCoatings: input.wallCoatings } : {}),
      ...(input.includePlaster !== undefined
        ? { includePlaster: input.includePlaster }
        : {}),
      ...(input.includeBondBeams !== undefined
        ? { includeBondBeams: input.includeBondBeams }
        : {}),
    };
    const roofLoads = parapetContributions(
        input.roof?.parapets ?? [],
        loaded,
        input.specificWeights,
      ),
      floorArea = includeStructuring ? planOutlineArea(
        [...loaded.geometry.walls, ...loaded.geometry.lintels, ...loaded.geometry.slabs].map((item) => item.geometry).concat(columns),
        rawTributary.slabs.map((slab) => slab.slabPolygon),
      ) : undefined;
    const verificationLengths=axialWallLengths(loaded, columns, floor.contactTolerance ?? 1e-3);
    const service = await AxialLoadService.calculate(
      query,
      prepared,
      building,
      // Frame members own weight beside the walls; the E.070 checks read the walls alone.
      [...supports, ...frameSupports(loaded)],
      {
        enabled: true,
        ...(placas.size ? { placas: Object.fromEntries(placas) } : {}),
        ...(input.objectLevels ? { objectLevels: input.objectLevels } : {}),
        ...(input.roof?.liveLoadPerArea === undefined ? {} : {roofLiveLoadPerArea: input.roof.liveLoadPerArea}),
        fm: units.convert(fm,'MPa','kPa'),
        ...(input.roof?.areaWeights
          ? { roofAreaWeights: input.roof.areaWeights }
          : {}),
        ...(floorArea===undefined?{}:{density: {
          floorAreaM2: floorArea,
          areaConfirmed: true,
          stories: input.levels.length,
          zoneFactor: seismicParameters.zoneFactor,
          useFactor: seismicParameters.useFactor,
          soilFactor: seismicParameters.soilFactor,
        }}),
      },
      roofLoads,
      verificationLengths,verifyAxial,
    );
    const seismic = addRoofPermanentLoads(
      await BuildingWeightService.calculate(
        query,
        {
          ...building,
          levels: building.levels.map((level,index)=>index === building.levels.length-1 && input.roof?.liveLoadPerArea !== undefined ? {...level,liveLoadPerArea:input.roof.liveLoadPerArea} : level),
          areaWeights: resolveBuildingAreaLoads(
            building,
            input.roof?.areaWeights,
          ),
        },
        prepared,
      ),
      roofLoads,
    );
    const contributions=(levels:typeof service.mass.levels)=>levels.flatMap(level=>level.result.contributions.map(item=>({
      levelId:level.id,owner:item.sourceTag??item.sourceHandle,component:item.itemName??weightComponentNames[item.kind],
      weight:item.weight,live:item.kind==='live-load',...(item.lintel?{lintel:item.lintel}:{}),centroid:{...item.centroid},
      ...(item.calculation?{calculation:item.calculation}:{}),
    })));
    const serviceContributions=contributions(service.mass.levels);
    const warnings = [
      ...orphanSlabAssignments(floor.slabAssignments??[],raw.geometry.slabs.map(slab=>slab.geometry)).map(assignment=>`Asignación de losa ${assignment.label??assignment.panelId} sin paño coincidente: revisar; se usa el régimen general en los paños nuevos.`),
      ...(!floor.sources.columns
        ? [
            "No se seleccionaron confinamientos: L se toma del polígono del muro. Confirma que incluya sus extremos físicos.",
          ]
        : []),
      ...(input.openings?.walls.length ? ["Vanos en muros: se descuentan del peso, pero el muro de columna ancha conserva su rigidez completa. Si el vano divide el muro, modélalo como dos muros unidos por un dintel."] : []),
      ...service.mass.warnings,
      ...seismic.warnings,
      ...(loaded.geometry.lintels.length
        ? [
            "Las cargas de dinteles usan partición tributaria geométrica hacia sus apoyos identificados; no son reacciones obtenidas de un análisis de vigas.",
          ]
        : []),
    ];
    const result:BuildingVerificationResult = {
      source: "autocad",
      calculationVersion:BUILDING_VERIFICATION_RESULT_VERSION,
      generatedAt: new Date().toISOString(),
      ...(placas.size ? { placas: supports.filter((wall) => placas.has(wall.handle)).map((wall) => wall.tag) } : {}),
      levels: input.levels.map((level, index) => ({
        id: level.id,
        index,
        seismicWeight: seismic.levels[index]!.result.totalWeight,
        seismicContributions:contributions([seismic.levels[index]!]),
        serviceContributions:serviceContributions.filter(item=>item.levelId===level.id || (index===input.levels.length-1&&item.levelId===service.roofId)),
        totalServiceWeight: service.metering
          .filter(
            (row) =>
              row.levelId === level.id ||
              (index === input.levels.length - 1 &&
                row.levelId === service.roofId),
          )
          .reduce((sum, row) => sum + row.total, 0),
        warnings,
      })),
      axial: service.checks.map(mapAxialCheck),
      axialByLevel: service.checksByLevel.map(mapAxialCheck),
      density: service.density.map((d) => ({
        direction: d.direction,
        wallCount: d.wallCount,
        providedWallArea: d.providedWallArea,
        floorArea: d.floorArea,
        result: d.report,
        ...(d.procedure?{procedure:d.procedure}:{}),
        contributions:service.checks.filter(row=>(row.category==='Muros X'?'x':'y')===d.direction).map(row=>({tag:row.tag,length:row.length,thickness:row.thickness})),
      })),
      thickness: includeStructuring ? input.levels.flatMap((level) =>
        supports.filter((wall) => !placas.has(wall.handle) && (!input.objectLevels?.[wall.handle] || input.objectLevels[wall.handle]!.includes(level.id))).map((wall) => ({
          tag: wall.tag,
          levelId: level.id,
          direction: wall.category === "Muros X" ? ("x" as const) : ("y" as const),
          thickness: wall.thickness,
          clearHeight: level.wallHeight,
          result: e070_2006.minimumRequirements.checkWallThickness({
            seismicZone: e070Zone(seismicParameters.zone),
            clearHeightM: level.wallHeight,
            effectiveThicknessM: wall.thickness,
          }),
        })),
      ) : [],
      plan: {
        walls: loaded.geometry.walls.map((wall) => ({
          tag: wall.tag!.trim(),
          direction: wall.category === "wall-y" ? ("y" as const) : ("x" as const),
          points: planPoints(wall.geometry),
        })),
        lintels: loaded.geometry.lintels.map((lintel) => planPoints(lintel.geometry)),
        columns: columns.map(planPoints),
        slabs: rawTributary.slabs.map((slab) => slab.slabPolygon.map(({ x, y }) => ({ x, y }))),
        tributary: tributary.slabs.flatMap((slab) => slab.cells.map((cell) => ({
          panelId:slabPanelId(slab.slabPolygon),
          supportTag: cell.supportTag ?? cell.supportHandle,
          area: cell.area,
          points: cell.polygon.map(({ x, y }) => ({ x, y })),
        }))),
      },
      seismicParameters,
      masonryUnit: input.masonryUnit,
      masonryProperties: {
        ...masonryProperties,
        masonryCompressiveStrengthMpa: fm,
        masonryShearStrengthMpa: input.masonryShearStrengthMpa ?? masonryProperties.masonryShearStrengthMpa,
      },
      warnings: [...new Set(warnings)],
    };
    return {result,preparation:{loaded,tributary,mass:seismic,axial:service,verificationLengths}};
  }
  /** Performs only the axial check on the exact previously prepared metering product. */
  static verifyPrepared(preparation:BuildingLoadPreparation,input:BuildingVerificationInput,result:BuildingVerificationResult){
    const axial=AxialLoadService.verifyMetered(preparation.axial,input,buildingSupports(preparation.loaded),{
      enabled:true,fm:units.convert(result.masonryProperties.masonryCompressiveStrengthMpa,'MPa','kPa'),...(placaFactors(input).size?{placas:Object.fromEntries(placaFactors(input))}:{}),...(input.objectLevels?{objectLevels:input.objectLevels}:{}),
    },preparation.loaded,preparation.verificationLengths);
    return {preparation:{...preparation,axial},result:{...result,axial:axial.checks.map(mapAxialCheck),axialByLevel:axial.checksByLevel.map(mapAxialCheck)}};
  }

}
function validateInput(i: BuildingVerificationInput) {
  if (!i.levels.length) throw new Error("Al menos un nivel requerido");
  const ids = new Set<string>();
  for (const l of i.levels) {
    if (
      !l.id.trim() ||
      ids.has(l.id) ||
      !Number.isFinite(l.wallHeight) ||
      l.wallHeight <= 0
    )
      throw new Error("Nivel duplicado o altura inválida");
    ids.add(l.id);
  }
  if (i.typicalFloor.sources.sills && !sillHeightsAreValid(i.typicalFloor))
    throw new Error('Define alturas positivas para los alféizares.');
  if (!lintelDepthsAreValid(i.typicalFloor.lintelDepths))
    throw new Error('Define peraltes positivos para los dinteles.');
  // The legacy plaster weight matters only while the legacy plaster is on.
  const weights = [i.specificWeights.masonry, i.specificWeights.concrete, ...(i.includePlaster === false ? [] : [i.specificWeights.plaster])];
  for (const n of [i.slabThickness, ...weights])
    if (!Number.isFinite(n) || n <= 0)
      throw new Error("Espesores y pesos específicos deben ser positivos");
  for (const n of [
    i.typicalFloor.liveLoadPerArea,
    i.typicalFloor.plasterThickness,
  ])
    if (!Number.isFinite(n) || n < 0)
      throw new Error("Carga o dimensión inválida");
  if (
    !Number.isFinite(i.seismicLiveLoadFactor) ||
    i.seismicLiveLoadFactor < 0 ||
    i.seismicLiveLoadFactor > 1
  )
    throw new Error("Factor de sobrecarga inválido");
  if (
    i.masonryShearStrengthMpa !== undefined &&
    (!Number.isFinite(i.masonryShearStrengthMpa) || i.masonryShearStrengthMpa <= 0)
  )
    throw new Error("v'm debe ser positiva");
  if (
    i.masonryStrengthMpa !== undefined &&
    (!Number.isFinite(i.masonryStrengthMpa) || i.masonryStrengthMpa <= 0)
  )
    throw new Error("fm debe ser positiva");
}

function mapAxialCheck(row:BuildingLoadPreparation["axial"]["checks"][number]):WallAxialVerification {return ({
      tag: row.tag,
      levelId: row.levelId,
      direction: row.category === "Muros X" ? "x" : "y",
      wallLength: row.length,
      effectiveThickness: row.thickness,
      serviceDeadLoad: row.dead,
      serviceLiveLoad: row.live,
      tributaryAreaPerFloor: row.tributaryArea,
      accumulatedTributaryArea: row.accumulatedTributaryArea,
      externalPlanArea: row.externalPlanArea,
      accumulatedExternalPlanArea: row.accumulatedExternalPlanArea,
      result: row.result,
      clearHeight:row.height,
      ...(row.utilization===undefined?{}:{utilization:row.utilization}),
      ...(row.procedure?{procedure:row.procedure}:{}),
    });}
