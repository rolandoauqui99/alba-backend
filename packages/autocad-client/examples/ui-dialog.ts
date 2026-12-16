import {AutoCad} from '@app-alba/autocad-client';

// Run with CADRUN, or: node packages/autocad-client/examples/ui-dialog.ts
// The API DLL is sufficient. Tools is only needed when using CADRUN.
interface SectionValues {label:string;width:number;height:number;filled:boolean}
const cad=new AutoCad();
try {
  await cad.connect();const session=await cad.currentDocument();
  const dialog=session.ui.createDialog<SectionValues>({
    title:'Crear seccion rectangular',width:440,height:390,modal:true,theme:'light',
    controls:[
      {type:'text',id:'label',label:'Etiqueta',value:'S1',required:true,maxLength:40},
      {type:'grid',id:'dimensions',columns:2,controls:[
        {type:'number',id:'width',label:'Ancho (m)',value:0.30,min:0.01,max:10,step:0.05,decimals:3,width:150},
        {type:'number',id:'height',label:'Peralte (m)',value:0.50,min:0.01,max:10,step:0.05,decimals:3,width:150},
      ]},
      {type:'checkbox',id:'filled',label:'Dibujar hatch',value:true},
      {type:'row',id:'actions',controls:[
        {type:'button',id:'create',text:'Crear',action:'submit'},
        {type:'button',id:'cancel',text:'Cancelar',action:'cancel'},
      ]},
    ],
  });
  // Asynchronous checks run in Node; modal validators must not call CAD.
  dialog.validate(async values=>{
    await new Promise(resolve=>setTimeout(resolve,30));
    return values.height<values.width?{height:'El peralte debe ser mayor o igual al ancho.'}:{};
  });
  dialog.on('create',async values=>{
    await session.doc.call('Activate');await session.doc.set({ActiveSpace:1});
    const layer={name:'UI_SECCIONES',color:'#4CB8F5'};
    await session.layers.create(layer);
    const rectangle=await session.model.addPolyline([[0,0],[values.width,0],[values.width,values.height],[0,values.height]],true);
    await rectangle.setLayer(layer);const handle=await rectangle.get<string>('Handle');
    await session.metadata.setRecord(handle,'UI_SECTION',{label:values.label,width:values.width,height:values.height});
    if(values.filled)await session.entities.create({kind:'hatch',layer,pattern:'ANSI31',scale:0.015,loops:[{kind:'outer',handles:[handle]}],associative:true});
    await session.drawing.text({x:values.width/2,y:values.height+0.1},0.07,values.label,{layer,alignment:'middle-center'});
    await session.doc.call('Regen',1);await cad.app.call('ZoomExtents');
    console.log('Seccion creada:',values,'Handle:',handle,'Area:',await rectangle.get('Area'));
  });
  await dialog.show();console.log('Resultado:',await dialog.waitForClose());
  await dialog.dispose();
}finally{await cad.close();}
