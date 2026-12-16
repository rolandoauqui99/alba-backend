import {AutoCad,type PlotSheetOptions} from '../../dist/index.js';

// Run: node examples/workflows/plotear-lamina.ts "C:\salida\lamina.pdf" "LAMINA_01"
const filePath=process.argv[2];
if(!filePath)throw new Error('Indica como primer argumento la ruta absoluta del PDF.');
const transport=new AutoCad();
try{
    await transport.connect();
    const plot=transport.plot;
    const device=(await plot.getDevices()).find(name=>/pdf.*\.pc3$/i.test(name));
    if(!device)throw new Error('No hay un dispositivo PDF .pc3 disponible.');
    const media=(await plot.getMedia(device)).find(paper=>Math.abs(Math.max(paper.widthMm,paper.heightMm)-420)<1&&Math.abs(Math.min(paper.widthMm,paper.heightMm)-297)<1);
    if(!media)throw new Error('El dispositivo no ofrece papel A3. Consulta getMedia y selecciona otro papel.');
    const sheet:PlotSheetOptions={
        name:process.argv[3]??'LAMINA_01',
        paper:{device,media:media.canonicalName,orientation:'landscape',printLineweights:true},
        marginMm:10,
        // Replace these bounds with the actual regions of your drawing.
        views:[
            {name:'Planta',model:{unit:'m',bounds:{minX:0,minY:0,maxX:20,maxY:12}},
                paper:{x:10,y:20,width:250,height:240},scale:{denominator:100}},
            {name:'Detalle',model:{unit:'m',bounds:{minX:30,minY:0,maxX:32,maxY:2}},
                paper:{x:280,y:20,width:120,height:240},scale:{denominator:20}},
        ],
    };
    console.log(await plot.createSheet(sheet));
    console.log(await plot.exportPdf({layout:sheet.name,filePath,overwrite:false}));
}finally{await transport.close();}
