import { mergeScenes, sceneExtent, type CadScene, type CadSheet } from '../../../shared/cadScene.js';
import { PLAN_DIMENSION_DECIMALS, planNames, planSheet, STRUCTURAL_PLAN_LAYERS, structuralPlanSheet } from './structuralPlan.js';
import { foundationPlanSheet } from './foundationPlan.js';
import { detailSheets } from './detailSheets.js';
import { onPaper, type SheetInfo, type SheetRequest } from './sheet.js';

/** A detail's texts on the paper, in millimetres, whatever its scale. */
const DETAIL_TEXT = 2.5;
/** The weights the details' layers print with, in millimetres: the concrete's outline heaviest, the steel next, the rest fine. */
const DETAIL_WEIGHTS: Readonly<Record<string, number>> = {
  [CONFINEMENT_LAYERS.foundation.name]: 0.35, [CONFINEMENT_LAYERS.soleras.name]: 0.35, [CONFINEMENT_LAYERS.bars.name]: 0.25, [CONFINEMENT_LAYERS.hoops.name]: 0.25,
  [CONFINEMENT_LAYERS.texts.name]: 0.18, [CONFINEMENT_LAYERS.table.name]: 0.18, [CONFINEMENT_LAYERS.dimensions.name]: 0.13, '0': 0.35,
};
/** Details with the weights of their layers for a sheet. */
const onDetailLayers = (items: readonly TitledScene[]): TitledScene[] => items.map((item) => ({ ...item,
  scene: { ...item.scene, layers: item.scene.layers.map((layer) => { const lineweight = DETAIL_WEIGHTS[layer.name]; return lineweight === undefined ? layer : { ...layer, lineweight }; }) } }));
/** Where the sheets of details go in the drawing: well below the plans' sheets, that stand at the plan. */
const DETAIL_DROP = 250;
const detailsTop = (items: readonly ModelPlanItem[]) => Math.min(0, ...items.flatMap((item) => item.points.map((point) => point.y))) - DETAIL_DROP;
import { currentJobRecords } from '../jobs.js';
import { planObjects } from '../geometry.js';
import { planPanels, slabPanelLayer } from '../slabPanels.js';
import { layerColor } from '../drawingLayers.js';
import { tributaryLayerOf } from '../tributaryLayers.js';
import { wallResults } from '../confinementResults.js';
import type { CadLayer } from '../../../shared/cadScene.js';
import type { ProjectDocument, ProjectSettings } from '../ProjectDocument.js';
import { CONFINEMENT_LAYERS, SECTION_TEXT, TRIBUTARY_CONTOUR, type CadExportSettings, type SheetSettings } from './cadExportSettings.js';
import { sectionLayers } from '../../workspace/sectionResults.js';
import { planScene, replicaScene, tributaryScene, type ModelPlanItem, type PlanItem } from './planScenes.js';
import { sectionSheetScene } from './sectionSheets.js';
import { sectionTableRows } from '../../workspace/sectionProperties.js';
import type { Formatter } from '../../workspace/format.js';
import { sameTag } from '../geometry.js';
import { confinementDrawings, type ConfinementDrawingPlan } from './confinementScenes.js';
import { foundationDrawings } from './foundationScenes.js';
import { confinementPlanOf } from '../confinementLayout.js';
import { layoutGrid, layoutRow, type TitledScene } from './layout.js';

/** Section sheets side by side before starting another row. */
const SHEETS_PER_ROW = 4;

const KEYS: Readonly<Record<string, PlanItem['key']>> = { column: 'columns', lintel: 'lintels', sill: 'sills' };

/** The plan in metres, each object with the layer key of its category; slabs as the panels the project uses. */
export function planItems(document: ProjectDocument): ModelPlanItem[] {
  const { settings } = document, modelLayer = (name: string) => ({ name, color: layerColor(settings, name) });
  const objects = planObjects(document.settings).filter((object) => !object.excluded && object.category !== 'slab').flatMap((object): ModelPlanItem[] => {
    const key = object.category === 'wall' ? (object.direction === 'y' ? 'wallsY' : 'wallsX') : KEYS[object.category];
    return key ? [{ key, name: object.name, points: object.points, closed: object.closed, layer: modelLayer(object.layer) }] : [];
  });
  return [...planPanels(settings).map((panel): ModelPlanItem => ({ key: 'slabs', name: panel.label, points: panel.points, closed: true, layer: modelLayer(slabPanelLayer(settings, panel)) })), ...objects];
}

export { CAD_EXPORT_PARTS, type CadExportPart } from './cadExportSettings.js';
import type { CadExportPart } from './cadExportSettings.js';
export const CAD_EXPORT_LABELS: Readonly<Record<CadExportPart, string>> = {
  structural: 'Plano de estructuración', foundation: 'Plano de cimentación', details: 'Detalles de confinamiento', plan: 'Plano', tributary: 'Áreas tributarias', sections: 'Secciones transformadas', confinement: 'Diseño de confinamientos',
};

/** Each drawing writes its title on a layer it already uses. */
const TITLE_LAYER: Readonly<Record<CadExportPart, (settings: CadExportSettings) => CadLayer>> = {
  structural: () => STRUCTURAL_PLAN_LAYERS.notes, foundation: () => STRUCTURAL_PLAN_LAYERS.notes, details: () => STRUCTURAL_PLAN_LAYERS.notes, plan: () => ({ name: '0' }), tributary: () => TRIBUTARY_CONTOUR, sections: () => SECTION_TEXT, confinement: () => CONFINEMENT_LAYERS.texts,
};

/** A drawing, and the sheets to plot it on where it is drawn on sheets. */
export type CadExportOutcome = { scene: CadScene; sheets?: readonly Omit<CadSheet, 'pdf'>[] } | { missing: string };

/** How numbers are written, and which properties a section sheet lists: as the project shows them. */
export interface CadExportPresentation { format: Formatter; sectionProperties: readonly string[] }

/**
 * One drawing, from the current results of the project; the tributary areas on a copy of the plan. The drawings start
 * at the origin of the drawing: the plan with its lower left corner at (0, 0). Each has its own place, the next to the
 * right of the one before, so exporting one after another never puts two on top of each other; the step 8 schedule,
 * sections and elevations go below them.
 */
/** What every sheet's title block says of the project: as the project's dialog has it, its name the project's. */
export function sheetInfoOf(settings: ProjectSettings): SheetInfo {
  const { owner = '', location = '', engineer = '', license = '', date = '', revision = '' } = settings.projectInfo ?? {};
  return { project: settings.id, owner, location, designer: engineer, license, date, revision };
}

export function cadExportScene(document: ProjectDocument, settings: CadExportSettings, part: CadExportPart, levels: readonly string[], { format, sectionProperties }: CadExportPresentation): CadExportOutcome {
  const areaText = (area: number) => `${format.quantity(area, 'area')} ${format.unit('area')}`;
  const jobs = currentJobRecords(document), items = planItems(document), replica = replicaScene(items);
  const extent = sceneExtent(replica) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }, width = extent.maxX - extent.minX;
  const gap = Math.max(width, extent.maxY - extent.minY, 1) * .25, title = { layer: TITLE_LAYER[part](settings), height: settings.textHeight * 2 };
  // Tops level with the plan's, set at (0, 0): the first place is where the plan's lower left corner meets the origin.
  const corner = (index: number) => ({ x: index * (width + gap), y: extent.maxY - extent.minY });
  const slot = (index: number, scenes: readonly TitledScene[]) => layoutRow(scenes, corner(index), gap, title);
  const onPlan = (scene: CadScene) => mergeScenes([replica, scene]);
  const model = jobs.model?.data, objects = planObjects(document.settings);
  // Sheets dimension in the project's unit of length, its symbol after each value.
  const inUnits = (): CadExportSettings => ({ ...settings, dimensions: { ...settings.dimensions, units: { lengthFactor: format.toDisplay(1, 'length'), suffix: format.unit('length') } } });
  // What a sheet is asked for: its own settings, and the project's data in its title block.
  const info = sheetInfoOf(document.settings), requestOf = ({ code, title, paper, scale, axes }: SheetSettings): SheetRequest =>
    ({ code, title, paper, ...(scale ? { scale } : {}), ...(axes === false ? { axes } : {}), info });
  switch (part) {
    case 'structural': {
      const outcome = structuralPlanSheet(document, items, inUnits(), requestOf(settings.structural), PLAN_DIMENSION_DECIMALS);
      return 'missing' in outcome ? outcome : { scene: outcome.scene, sheets: [outcome.sheet] };
    }
    case 'foundation': {
      const records = jobs.confinement?.data.elements;
      if (!records?.length) return { missing: 'Ejecuta Diseño de confinamientos.' };
      const { paper, detailsCode } = settings.foundation, sheetSettings = inUnits();
      const plan = foundationPlanSheet(document, items, records, sheetSettings, requestOf(settings.foundation), PLAN_DIMENSION_DECIMALS);
      if ('missing' in plan) return plan;
      // The sections of the types, at a scale of details, on sheets of their own after the plan's.
      const details = detailSheets((at) => onDetailLayers(foundationDrawings(records, { ...sheetSettings, textHeight: onPaper(DETAIL_TEXT / 0.3, at) })),
        { code: detailsCode, title: 'Detalles de cimentación', paper, info }, { top: detailsTop(items), lane: 0 });
      if ('missing' in details) return details;
      return { scene: mergeScenes([plan.scene, ...details.sheets.map((item) => item.scene)]), sheets: [plan.sheet, ...details.sheets.map((item) => item.sheet)] };
    }
    case 'details': {
      const records = jobs.confinement?.data.elements;
      if (!records?.length) return { missing: 'Ejecuta Diseño de confinamientos.' };
      const sheetSettings = inUnits();
      // In black on the sheet: the model's layers, and their colours, left to the plan.
      const plan: ConfinementDrawingPlan = confinementPlanOf(document.settings), only = (what: Partial<CadExportSettings['confinement']>, factor: number, at: number) =>
        confinementDrawings({ plan, records, levels, walls: (levelId) => wallResults(records, levelId) }, { ...sheetSettings, textHeight: onPaper(DETAIL_TEXT / factor, at),
          confinement: { ...settings.confinement, plan: false, schedule: false, sections: false, elevations: false, ...what } });
      const sheets = detailSheets((at) => {
        const schedule = only({ schedule: true }, 1, at).schedule, sections = only({ sections: true }, 0.3, at).sections, elevations = only({ elevations: true }, 0.6, at).elevations;
        return onDetailLayers([...(schedule ? [schedule] : []), ...sections, ...elevations]);
      }, requestOf(settings.details), { top: detailsTop(items), lane: 1 });
      return 'missing' in sheets ? sheets : { scene: mergeScenes(sheets.sheets.map((item) => item.scene)), sheets: sheets.sheets.map((item) => item.sheet) };
    }
    case 'plan': return { scene: mergeScenes(slot(0, [{ scene: planScene(items, settings) }]).scenes) };
    case 'tributary': {
      const cells = (jobs.verification ?? jobs.metering)?.data.plan?.tributary;
      if (!cells?.length) return { missing: 'Ejecuta Metrados.' };
      // The plan with its axes and dimensions, the cells over it, their texts sized for the paper; below the foundation plan's sheet.
      const coloured = cells.map((cell) => ({ ...cell, color: layerColor(document.settings, tributaryLayerOf(document.settings, cell.supportTag)) })), sheetSettings = inUnits();
      const outcome = planSheet(document, items, sheetSettings, requestOf(settings.tributarySheet), PLAN_DIMENSION_DECIMALS, {
        labelOf: planNames(sheetSettings), overlay: (at) => tributaryScene(coloured, { ...sheetSettings, textHeight: onPaper(DETAIL_TEXT, at) }, areaText),
        band: () => ({ layers: [], entities: [] }), slot: 2 });
      return 'missing' in outcome ? outcome : { scene: outcome.scene, sheets: [outcome.sheet] };
    }
    case 'sections': {
      if (!model?.sections.length) return { missing: 'Ejecuta Generación del modelo estructural.' };
      // Every wall's section at a scale of details, on as many sheets as they take.
      const sheetSettings = inUnits();
      const sheets = detailSheets((at) => model.sections.map((section) => ({ title: section.tag, scene: sectionSheetScene({ section, layers: sectionLayers(section, objects),
        rows: settings.sections.properties ? sectionTableRows(section, model.walls.find((wall) => sameTag(wall.id, section.tag)), format, sectionProperties) : [] }, { ...sheetSettings, textHeight: onPaper(DETAIL_TEXT, at) }, format.decimals('length')) })),
        requestOf(settings.sectionsSheet), { top: detailsTop(items), lane: 2 });
      return 'missing' in sheets ? sheets : { scene: mergeScenes(sheets.sheets.map((item) => item.scene)), sheets: sheets.sheets.map((item) => item.sheet) };
    }
    case 'confinement': {
      const records = jobs.confinement?.data.elements;
      if (!records?.length) return { missing: 'Ejecuta Diseño de confinamientos.' };
      const objects = planObjects(document.settings).filter((object) => !object.excluded);
      const plan: ConfinementDrawingPlan = { ...confinementPlanOf(document.settings),
        layerOf: (name) => { const object = objects.find((item) => sameTag(item.name, name)); return object && { name: object.layer, color: layerColor(document.settings, object.layer) }; },
      };
      const drawings = confinementDrawings({ plan, records, levels, walls: (levelId) => wallResults(records, levelId) }, settings);
      const plans = slot(3, drawings.plans);
      const schedule = layoutRow(drawings.schedule ? [drawings.schedule] : [], { x: 0, y: -gap * 2 }, gap, title);
      const sections = layoutGrid(drawings.sections, 6, { x: (drawings.schedule ? schedule.maxX : 0) + gap, y: -gap * 2 }, gap * .3, { ...title, height: settings.textHeight * .6 });
      const elevations = layoutGrid(drawings.elevations, 4, { x: 0, y: Math.min(schedule.minY, sections.minY) - gap }, gap * .5, title);
      // The foundation is the first storey's whatever level is drawn: its types below the rest.
      const foundations = layoutGrid(settings.confinement.foundation ? foundationDrawings(records, settings) : [], 4, { x: 0, y: Math.min(schedule.minY, sections.minY, elevations.minY) - gap }, gap * .5, { ...title, height: settings.textHeight * .6 });
      const scene = mergeScenes([...plans.scenes, ...schedule.scenes, ...sections.scenes, ...elevations.scenes, ...foundations.scenes]);
      return scene.entities.length ? { scene } : { missing: 'Elige al menos un dibujo del paso 8.' };
    }
  }
}
