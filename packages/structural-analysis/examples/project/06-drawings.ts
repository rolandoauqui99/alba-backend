import type {LayerReference} from '@app-alba/layers';
import { HatchPatterns } from '@app-alba/autocad-client';
import { geometry } from './03-geometry.ts';
import type { ProjectAnalysisOptions } from '../../dist/index.js';
import { RgbColor } from '../../dist/index.js';




export const drawings: ProjectAnalysisOptions['drawings'] = {
  sections: {
    enabled: true,
    presentation: "plan", // 'plan': posiciones originales con offset; 'sheets': laminas ordenadas.
    sheet: { originX: { x: 0, y: -30 }, originY: { x: 40, y: -30 }, columns: 3,
      cellWidth: 10, cellHeight: 9, textHeight: 0.16, decimals: 4,
      centroidAxes: true, showOutOfPlaneShearArea: false },
    x: { layer: {name:'SECCIONESX',color:'lime'}, offsetX: 0, offsetY: -25 },
    y: { layer: {name:'SECCIONESY',color:'cyan'}, offsetX: 20, offsetY: -25 },
  },
  tributary: {
    enabled: true,
    options: {
      position: { offsetX: 20, offsetY: 0 },
      plan: { 
        enabled: true,
        layers: [geometry.layers.wallsX, geometry.layers.wallsY, geometry.layers.lintels,
        geometry.layers.columns, geometry.layers.sills].filter((layer): layer is LayerReference => !!layer) },
      boundary: { enabled: true, layer: {name:'ALBA_AREAS_TRIBUTARIAS',color:'red'} },
      labels : {
            enabled : true,
            color : "yellow",
            decimals: 3,
            height: 0.10,
            unit : "m²",
            alignToLongestSide: true,
            showSupportTag : false
        },
      hatch : {
            enabled: true,
            angleDegrees : 0.785,
            pattern : "ANSI31",
            scale: 0.025,
            layer: "HATCH",
            colors: [
                new RgbColor(230, 57, 70),
                new RgbColor(46, 160, 67),
                new RgbColor(65, 105, 225),
                new RgbColor(255, 159, 28),
                new RgbColor(155, 89, 182),
                new RgbColor(0, 170, 180),
                new RgbColor(220, 70, 140),
                new RgbColor(170, 130, 40),
                new RgbColor(100, 154, 255),
                new RgbColor(110, 125, 145),
            ]
        },
    },
  },
};
