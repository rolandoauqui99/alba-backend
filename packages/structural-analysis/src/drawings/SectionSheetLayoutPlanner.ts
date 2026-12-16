import { NumberFormatter, type NumberFormatSettings } from '@app-alba/engineering-units';
import { boundingBox, compareWallTags } from '@app-alba/analysis-core';
import type { Point2, AnalysisDirection, SpatialFrameSection } from '@app-alba/structural-core/domain/types';

export interface SectionSheetOptions {
  /** Esquina superior izquierda de cada lamina, en metros del dibujo. */
  originX?: Point2;
  originY?: Point2;
  columns?: number;
  cellWidth?: number;
  cellHeight?: number;
  textHeight?: number;
  decimals?: number;
  centroidAxes?: boolean;
  showOutOfPlaneShearArea?: boolean;
}
export interface SectionSheetEntry {
  tag: string;
  direction: AnalysisDirection;
  polygon: readonly Point2[];
  centroid: Point2;
  properties: Pick<SpatialFrameSection, 'area' | 'as2' | 'as3' | 'i22' | 'i33' | 'torsion'>;
}
export type SheetPrimitive = {kind:'polyline';points:Point2[];role:'outline'|'frame'|'axes';closed:boolean}
 | {kind:'text';point:Point2;height:number;text:string;role:'text'|'axes'};

/** Pure placement and annotation; never changes the section or its numerical properties. */
export class SectionSheetLayoutPlanner {
  static settings(options: SectionSheetOptions = {}) {
    const s = {originX:{x:0,y:-30},originY:{x:40,y:-30},columns:3,cellWidth:10,cellHeight:9,
      textHeight:.16,decimals:4,centroidAxes:true,showOutOfPlaneShearArea:false,...options};
    if (!Number.isInteger(s.columns) || s.columns < 1 || s.columns > 20) throw new Error('Laminas: columnas debe ser un entero entre 1 y 20.');
    if (![s.cellWidth,s.cellHeight,s.textHeight].every(v=>Number.isFinite(v)&&v>0)
      || s.cellWidth < s.textHeight*48 || s.cellHeight < s.textHeight*40) throw new Error('Laminas: aumenta el ancho/alto de celda o reduce la altura de texto.');
    if (!Number.isInteger(s.decimals) || s.decimals<0 || s.decimals>8) throw new Error('Laminas: decimales debe estar entre 0 y 8.');
    if (![s.originX.x,s.originX.y,s.originY.x,s.originY.y].every(Number.isFinite)) throw new Error('Laminas: origenes invalidos.');
    return s;
  }

  plan(entries: readonly SectionSheetEntry[], options: SectionSheetOptions = {}, units={length:'m',scale:1}, numberFormat?: NumberFormatSettings) {
    const s=SectionSheetLayoutPlanner.settings(options), t=s.textHeight, margin=3*t;
    if (!(units.scale>0) || !Number.isFinite(units.scale)) throw new Error('Laminas: conversion de unidades invalida.');
    const areaWidth=s.cellWidth-2*margin, areaHeight=s.cellHeight-19*t;
    if(entries.some(e=>!e.tag.trim()||![e.centroid.x,e.centroid.y,...Object.values(e.properties)].every(Number.isFinite))) throw new Error('Laminas: identidad o propiedades de seccion invalidas.');
    const bounds=entries.map(e=>boundingBox([...e.polygon]));
    if (bounds.some(b=>![b.xMin,b.xMax,b.yMin,b.yMax].every(Number.isFinite) || b.xMax<=b.xMin || b.yMax<=b.yMin)) throw new Error('Laminas: seccion degenerada.');
    const numbers=numberFormat&&new NumberFormatter(numberFormat);
    const number=(v:number)=>numbers?numbers.format(v,{category:'section',keepMagnitude:true}):v!==0&&Math.abs(v)<10**-s.decimals?v.toExponential(2):v.toFixed(s.decimals);
    const sheets = (['x','y'] as const).flatMap(direction=>{
      const walls=entries.filter(e=>e.direction===direction).sort((a,b)=>compareWallTags(a.tag,b.tag));
      if (!walls.length) return [];
      // Fit each direction independently; allow enlargement while preserving relative sizes.
      const scale=Math.min(...walls.map(wall=>{
        const b=boundingBox([...wall.polygon]);
        return Math.min((areaWidth-4*t)/(b.xMax-b.xMin),(areaHeight-4*t)/(b.yMax-b.yMin));
      }));
      const origin=direction==='x'?s.originX:s.originY, columns=Math.min(s.columns,walls.length), rows=Math.ceil(walls.length/columns);
      const primitives:SheetPrimitive[]=[];
      const text=(point:Point2,text:string,height=t,role:'text'|'axes'='text')=>primitives.push({kind:'text',point,text,height,role});
      const line=(points:Point2[],role:'frame'|'axes',closed=false)=>primitives.push({kind:'polyline',points,role,closed});
      text({x:origin.x,y:origin.y+4*t},`SECCIONES TRANSFORMADAS - DIRECCION ${direction.toUpperCase()}`,t*1.5);
      walls.forEach((wall,i)=>{
        const left=origin.x+(i%columns)*s.cellWidth, top=origin.y-Math.floor(i/columns)*s.cellHeight;
        line([{x:left,y:top},{x:left+s.cellWidth,y:top},{x:left+s.cellWidth,y:top-s.cellHeight},{x:left,y:top-s.cellHeight}],'frame',true);
        text({x:left+margin,y:top-2*t},`MURO ${wall.tag}`,t*1.3);
        const b=boundingBox([...wall.polygon]);
        const dx=left+s.cellWidth/2-(b.xMin+b.xMax)*scale/2;
        const dy=top-4*t-areaHeight/2-(b.yMin+b.yMax)*scale/2;
        const place=(p:Point2)=>({x:p.x*scale+dx,y:p.y*scale+dy});
        primitives.push({kind:'polyline',points:wall.polygon.map(place),role:'outline',closed:true});
        const c=place(wall.centroid);
        if(s.centroidAxes){
          const x0=b.xMin*scale+dx-2*t,x1=b.xMax*scale+dx+2*t;
          const y0=b.yMin*scale+dy-2*t,y1=b.yMax*scale+dy+2*t;
          // Interrupted reference lines keep the contour and centroid visible.
          line([{x:x0,y:c.y},{x:c.x-t/2,y:c.y}],'axes');
          line([{x:c.x+t/2,y:c.y},{x:x1,y:c.y}],'axes');
          line([{x:c.x,y:y0},{x:c.x,y:c.y-t/2}],'axes');
          line([{x:c.x,y:c.y+t/2},{x:c.x,y:y1}],'axes');
          text({x:x1-t,y:c.y+t/2},'22',t*.75,'axes');
          text({x:c.x+t/2,y:y1-t},'33',t*.75,'axes');
          text({x:c.x+t/2,y:c.y+t/2},'C',t*.8,'axes');
        }
        const p=wall.properties,u=units.length,q=units.scale;
        const values=[`A = ${number(p.area*q*q)} ${u}2`,
          `${direction==='x'?'AS2':'AS3'} = ${number((direction==='x'?p.as2:p.as3)*q*q)} ${u}2`,
          ...(s.showOutOfPlaneShearArea?[`${direction==='x'?'AS3':'AS2'} = ${number((direction==='x'?p.as3:p.as2)*q*q)} ${u}2`]:[]),
          `I33 = ${number(p.i33*q**4)} ${u}4`, `I22 = ${number(p.i22*q**4)} ${u}4`,
          `xcm = ${number((wall.centroid.x-b.xMin)*q)} ${u}; ycm = ${number((wall.centroid.y-b.yMin)*q)} ${u}`];
        values.forEach((value,j)=>text({x:left+margin,y:top-s.cellHeight+(values.length-j)*1.55*t},value));
      });
      return [{direction,scale,columns,rows,origin,width:columns*s.cellWidth,height:rows*s.cellHeight,primitives}];
    });
    if(sheets.length===2){
      const [a,b]=sheets;
      if(a!.origin.x < b!.origin.x+b!.width && a!.origin.x+a!.width > b!.origin.x
        && a!.origin.y-a!.height < b!.origin.y+6*t && a!.origin.y+6*t > b!.origin.y-b!.height)
        throw new Error('Las laminas X/Y se superponen. Separa sus origenes o reduce las columnas.');
    }
    return sheets;
  }
}
