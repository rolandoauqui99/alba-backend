import type {LayerStyleSource} from './LayerStyleSource.js';
import type {GeometryQuery as AnalysisGeometryQuery} from '@app-alba/analysis-core';
import type {CadDrawing as AutoCadDrawing} from '@app-alba/autocad-client';

export type GeometryQuery=AnalysisGeometryQuery;
export type CadDrawing=AutoCadDrawing;

/** Read access to the drawing plus the document used by drawing generators. */
export interface CadContext {
  query: GeometryQuery;
  drawing: CadDrawing;
  layerStyles?:LayerStyleSource;
  /** Names of the layers the drawing has. */
  layers?:()=>Promise<readonly string[]>;
  /** Gives a layer of the drawing the colour it has in the model. */
  recolor?:(layer:string,color:number|string)=>Promise<void>;
  dimensionStyle?:CadTarget['dimensionStyle'];
  textStyle?:CadTarget['textStyle'];
  layerLook?:CadTarget['layerLook'];
  linetypeScale?:CadTarget['linetypeScale'];
  plot?:CadTarget['plot'];
}

/** A drawing to write in, and the layers it already has. */
export interface CadTarget {
  drawing: CadDrawing;
  layers(): Promise<readonly string[]>;
  /** Gives a layer of the drawing the colour it has in the model. */
  recolor(layer: string, color: number | string): Promise<void>;
  /** Adds a dimension style to the drawing, in its unit; one it has already by that name takes this look. */
  dimensionStyle(name: string, style: import('../shared/cadScene.js').CadDimensionStyle): Promise<void>;
  /** Adds a text style of a font to the drawing; one it has already by that name takes this font. */
  textStyle?(name: string, font: string): Promise<void>;
  /** Gives a layer the weight its lines print with (hundredths of a millimetre, as AutoCAD's enum) and a linetype, loaded from acadiso.lin where the drawing lacks it. */
  layerLook?(name: string, look: { lineweight?: number; linetype?: string }): Promise<void>;
  /** Sets the drawing's LTSCALE. */
  linetypeScale?(scale: number): Promise<void>;
  /** Its layouts: sheets of paper with viewports, and their printing to PDF. */
  plot?: import('./CadSheetPlotter.js').SheetPlot;
}

/** A unit of CAD work; its lifetime is owned by the injected connection service. */
export type GeometrySession = <T>(work: (cad: CadContext) => Promise<T>) => Promise<T>;
