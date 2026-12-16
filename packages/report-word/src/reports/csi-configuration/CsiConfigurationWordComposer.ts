import {Document,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,TableLayoutType,BorderStyle,AlignmentType,VerticalAlign,ImageRun,PageOrientation} from 'docx';
import type {CsiConfigurationSnapshot} from '@app-alba/reporting';
import type {CsiReportImage} from './CsiEvidenceReader.js';

/** One evidence image per page; wide native CSI tables are split by fields, retaining row IDs. */
export class CsiConfigurationWordComposer {
  compose(snapshot:CsiConfigurationSnapshot,images:readonly CsiReportImage[],jsonName:string,maxRows=0) {
    const width=14400,border={style:BorderStyle.SINGLE,size:4,color:'D9D9D9'};
    const p=(text:string)=>new Paragraph({text,spacing:{after:100}});
    const children:(Paragraph|Table)[]=[new Paragraph({style:'Normal',children:[new TextRun({text:`Configuración ${snapshot.engine.toUpperCase()}`,bold:true,size:32})]}),
      p(`Modelo: ${snapshot.modelPath}`),p(`Versión: ${snapshot.version}, unidades: ${snapshot.units}, lectura: ${snapshot.capturedAt}`),
      p(`Tablas leídas: ${snapshot.tables.length}. Tablas con error: ${snapshot.catalog.filter(t=>t.status==='failed').length}. Datos completos: ${jsonName}.`),
      p(`Configuración: ${snapshot.fingerprint}`)];
    if(!images.length)children.push(p('Sin capturas reales adjuntas. Los datos siguientes se leyeron del modelo mediante la API.'));
    for(const warning of snapshot.warnings)children.push(p(warning));
    for(const image of images) {
      const w=Math.min(950,image.width),h=Math.min(530,w*image.height/image.width),f=h/(w*image.height/image.width);
      children.push(new Paragraph({style:'Normal',children:[new TextRun({text:image.caption,bold:true,size:26})],pageBreakBefore:true,keepNext:true}),
        p(`Captura real del ${image.capturedAt}`),new Paragraph({alignment:AlignmentType.CENTER,children:[new ImageRun({type:image.type,data:image.data,
          transformation:{width:Math.round(w*f),height:Math.round(h)},altText:{title:image.caption,name:image.caption,description:`Ventana real de ${snapshot.engine.toUpperCase()}`}})]}));
    }
    for(const table of snapshot.tables) {
      children.push(new Paragraph({style:'Normal',children:[new TextRun({text:table.name,bold:true,size:26})],pageBreakBefore:true,keepNext:true}),p(`${table.key}, ${table.rows.length} registros`));
      const records=maxRows>0?table.rows.slice(0,maxRows):table.rows;
      for(let first=0;first<table.fields.length;first+=6) {
        const fields=table.fields.slice(first,first+6);
        const heads=['#',...fields.map(f=>`${f.name}${f.unit?` (${f.unit})`:''}`)];
        const rows=[heads,...records.map((r,index)=>[String(index+1),...r.slice(first,first+fields.length).map(v=>v??'—')])];
        const widths=[600,...fields.map(()=>Math.floor((width-600)/fields.length))];
        const tableRows=rows.map((row,index)=>new TableRow({
          tableHeader:index===0,cantSplit:true,
          children:row.map((text,i)=>new TableCell({
            width:{size:widths[i]!,type:WidthType.DXA},verticalAlign:VerticalAlign.CENTER,
            margins:{top:80,bottom:80,left:90,right:90},shading:{fill:index===0?'E9EDF0':'FFFFFF'},
            children:[new Paragraph({children:[new TextRun({text,bold:index===0,size:20})],spacing:{after:0,line:240}})],
          })),
        }));
        children.push(new Table({width:{size:width,type:WidthType.DXA},layout:TableLayoutType.FIXED,columnWidths:widths,
          borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border},
          rows:tableRows}));
        children.push(p(''));
      }
      if(records.length<table.rows.length)children.push(p(`Se muestran ${records.length} de ${table.rows.length} registros. Todos los registros están en ${jsonName}.`));
    }
    return new Document({title:`Configuración ${snapshot.engine.toUpperCase()}`,styles:{default:{document:{run:{font:'Calibri',size:22,color:'000000'}}}},sections:[{properties:{page:{size:{width:16838,height:11906,orientation:PageOrientation.LANDSCAPE},margin:{top:800,bottom:800,left:1000,right:1000}}},children}]});
  }
}
