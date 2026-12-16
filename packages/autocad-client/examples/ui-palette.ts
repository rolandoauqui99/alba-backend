import {AutoCad,APoint} from '@app-alba/autocad-client';

interface PaletteValues {
  width:number;height:number;name:string;filled:boolean;scale:number;material:string;preset:string|null;
  catalog:{name:string;fc:number;active:boolean}[];
}
const cad=new AutoCad();
try {
  await cad.connect();const session=await cad.currentDocument();
  const palette=session.ui.createPalette<PaletteValues>({title:'SDK TypeScript - secciones',dock:'right',width:420,height:650,theme:'dark',syncDocument:true});
  palette.addTab({title:'Geometria',controls:[
    {type:'group',id:'sectionGroup',label:'Seccion',controls:[
      {type:'text',id:'name',label:'Nombre',value:'C1',required:true},
      {type:'number',id:'width',label:'Ancho (m)',min:0.01,value:0.3},
      {type:'number',id:'height',label:'Peralte (m)',min:0.01,value:0.5},
      {type:'checkbox',id:'filled',label:'Hatch',value:true},
    ]},
    {type:'slider',id:'scale',label:'Escala grafica',min:1,max:5,value:1},
    {type:'label',id:'selectionInfo',text:'Seleccion: ninguna'},
    {type:'row',id:'actionRow',controls:[{type:'button',id:'draw',text:'Dibujar'},{type:'button',id:'close',text:'Cerrar',action:'cancel'}]},
    {type:'label',id:'status',text:'Lista para dibujar en el documento de origen.'},
  ]});
  palette.addTab({title:'Catalogo',controls:[
    {type:'radio',id:'material',label:'Material',value:'concrete',options:[{value:'concrete',label:'Concreto'},{value:'steel',label:'Acero'}]},
    {type:'tabs',id:'catalogViews',tabs:[
      {title:'Arbol',controls:[{type:'tree',id:'preset',nodes:[{id:'columns',text:'Columnas',children:[{id:'small',text:'0.30 x 0.50'},{id:'large',text:'0.40 x 0.60'}]}]}]},
      {title:'Tabla editable',controls:[{type:'table',id:'catalog',editable:true,height:220,
        columns:[{id:'name',title:'Nombre',type:'text'},{id:'fc',title:'fc (kg/cm2)',type:'number'},{id:'active',title:'Activo',type:'checkbox'}],
        value:[{name:'C210',fc:210,active:true},{name:'C280',fc:280,active:false}],
      }]},
    ]},
  ]});
  let index=0;
  palette.on('draw',async values=>{
    await session.doc.call('Activate');await session.doc.set({ActiveSpace:1});
    const layer={name:'UI_PALETA',color:values.material==='steel'?'#FFBD59':'#4CB8F5'};
    await session.layers.create(layer);
    const x=index++*3,w=values.width*values.scale,h=values.height*values.scale;
    const entity=await session.model.addPolyline([[x,0],[x+w,0],[x+w,h],[x,h]],true);await entity.setLayer(layer);
    const handle=await entity.get<string>('Handle');
    await session.metadata.setRecord(handle,'UI_SECTION',{name:values.name,width:values.width,height:values.height,material:values.material,graphicScale:values.scale});
    if(values.filled)await session.entities.create({kind:'hatch',layer,pattern:'SOLID',loops:[{kind:'outer',handles:[handle]}]});
    await session.doc.call('Regen',1);await cad.app.call('ZoomWindow',new APoint(-1,-1),new APoint(Math.max(5,x+w+1),Math.max(4,h+1)));
    await palette.update({controls:{status:{text:`Creado ${values.name}. Handle ${handle}.`}}});console.log(values);
  });
  palette.onEvent(async event=>{
    if(event.kind==='selection-changed')await palette.update({controls:{selectionInfo:{text:`Seleccion: ${event.handles?.join(', ')||'ninguna'}`}}});
    if(event.kind==='change'&&event.controlId==='preset'){
      if(event.values.preset==='small')await palette.setValues({width:0.3,height:0.5});
      if(event.values.preset==='large')await palette.setValues({width:0.4,height:0.6});
    }
    if(event.kind==='document-activated')console.log('Documento activado:',event.message,'; la paleta sigue vinculada al documento de origen.');
  });
  await palette.show();await palette.waitForClose();await palette.dispose();
}finally{await cad.close();}
