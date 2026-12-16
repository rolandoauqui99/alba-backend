import type ExcelJS from 'exceljs';
import type {ReportRows} from '@app-alba/reporting';
import {fontOf,inkOn,solid,workbookStyle} from './WorkbookStyle.js';
/** Presentation of the paired story columns, independently of force extraction. */
export class CsiWallForcesSheetWriter {
  write(sheet: ExcelJS.Worksheet, rows: ReportRows, cellFormat?: (header: string, scientific: boolean) => string): void {
    const headers=rows[0]!;
    sheet.spliceRows(1,1,Array(headers.length).fill(''),Array(headers.length).fill(''));
    sheet.getCell(1,1).value='Muro';
    sheet.mergeCells(1,1,2,1);
    for(let column=2;column<=headers.length;column+=2){
      const shear=String(headers[column-1]),moment=String(headers[column]);
      const split=shear.lastIndexOf('_Ve_');
      sheet.getCell(1,column).value=shear.slice(0,split);
      sheet.mergeCells(1,column,1,column+1);
      sheet.getCell(2,column).value=`Ve (${shear.slice(split+4)})`;
      sheet.getCell(2,column+1).value=`Me (${moment.slice(moment.lastIndexOf('_Me_')+4)})`;
    }
    const style=workbookStyle();
    for(let index=1;index<=2;index++){
      const row=sheet.getRow(index); row.height=26;
      row.eachCell({includeEmpty:true},cell=>{
        cell.font=fontOf(style,{bold:true,color:{argb:inkOn(style.header)}});
        cell.fill=solid(style.header);
        cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
        cell.border={top:{style:'thin'},bottom:{style:'thin'},left:{style:'thin'},right:{style:'thin'}};
      });
    }
    for(let index=3;index<=sheet.rowCount;index++)sheet.getRow(index).eachCell(cell=>{
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:index%2?'E2EFDA':'FFFFFF'}};
      cell.alignment={horizontal:typeof cell.value==='number'?'right':'center',vertical:'middle'};
      if(typeof cell.value==='number')cell.numFmt=cellFormat?.(String(rows[0]![Number(cell.col)-1]),false)??'0.000';
    });
    sheet.views=[{state:'frozen',ySplit:2,xSplit:1,showGridLines:false}];
    delete sheet.autoFilter;
    sheet.pageSetup={...sheet.pageSetup,printTitlesRow:'1:2'};
  }
}
