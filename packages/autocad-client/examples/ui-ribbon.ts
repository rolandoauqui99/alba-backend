import {AutoCad} from '@app-alba/autocad-client';

const cad=new AutoCad();
try {
  await cad.connect();const session=await cad.currentDocument();
  // Open AutoCAD's Ribbon with RIBBON if capabilities report it unavailable.
  const ribbon=session.ui.createRibbon({title:'TypeScript SDK',panels:[{
    title:'Demostracion',items:[
      {id:'section',text:'Crear seccion',onClick:async()=>{
        const result=await session.ui.showForm<{width:number;height:number}>({title:'Seccion desde Ribbon',controls:[
          {type:'number',id:'width',label:'Ancho',value:0.3,min:0.01},
          {type:'number',id:'height',label:'Peralte',value:0.5,min:0.01},
          {type:'button',id:'accept',text:'Crear',action:'submit'},
          {type:'button',id:'cancel',text:'Cancelar',action:'cancel'},
        ]});
        if(result){await session.doc.call('Activate');await session.doc.set({ActiveSpace:1});await session.model.addPolyline([[0,0],[result.width,0],[result.width,result.height],[0,result.height]],true);await session.doc.call('Regen',1);await cad.app.call('ZoomExtents');}
      }},
      {id:'viewMenu',text:'Vista',items:[
        {id:'extents',text:'Zoom extension',onClick:async()=>{await session.doc.call('Activate');await cad.app.call('ZoomExtents');}},
        {id:'regenerate',text:'Regenerar',onClick:async()=>{await session.doc.call('Regen',1);}},
      ]},
      {id:'finish',text:'Retirar interfaz'},
    ],
  }]});
  ribbon.on('finish',async()=>{await ribbon.close();});
  await ribbon.show();await ribbon.waitForClose();await ribbon.dispose();
}finally{await cad.close();}
