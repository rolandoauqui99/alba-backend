import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import { Layer, AutoCad } from '@app-alba/autocad-client';
import { TributaryAreaService, TributaryAreaDrawer, WallFusionService, WallFusionDrawer } from '@app-alba/autocad-client/analysis';
import { ByLayer } from '@app-alba/analysis-core';

/** Standalone example: coordinates in metres; E values must use the same stress unit. */
export async function dibujarAreasYSecciones(config) {
  if(config.drawingLengthUnit!=='m')throw new Error('Este ejemplo requiere geometria dibujada en metros.');
  const {layers,materials,slabBehavior}=config;
  for(const key of ['wallsX','wallsY','slabs']){
    if(!layers?.[key]||!Layer.name(layers[key]))throw new Error(`Configura layers.${key}.`);
  }
  for(const key of ['concreteElasticModulus','masonryElasticModulus']){
    if(typeof materials?.[key]!=='number'||!Number.isFinite(materials[key])||materials[key]<=0)throw new Error(`Configura materials.${key} con un numero positivo.`);
  }
  if(!['bidirectional','unidirectional'].includes(slabBehavior?.type))throw new Error('Configura slabBehavior.type.');
  if(slabBehavior.type==='unidirectional'&&(!['x','y'].includes(slabBehavior.spanDirection)||!(slabBehavior.thickness>0)))throw new Error('Configura spanDirection x/y y thickness en metros.');
  const offsets=config.offsets??{};
  for(const name of ['tributary','sectionsX','sectionsY']){
    for(const axis of ['offsetX','offsetY']){
      if(!Number.isFinite(offsets[name]?.[axis]??0))throw new Error(`offsets.${name}.${axis}: numero no valido.`);
    }
  }
  const transport=new AutoCad();
  try {
    await transport.connect();
    const query=transport.geometry;
    const drawing=transport.drawing;
    const sources=Object.fromEntries(['slabs','wallsX','wallsY','lintels','sills']
      .filter(key=>layers[key]&&Layer.name(layers[key])).map(key=>[key,new ByLayer(layers[key])]));

    // Calculate first; external drawing begins only after both results are ready.
    const areas=await TributaryAreaService.analyze(query,{sources,slabBehavior});
    if(!areas.slabs.length)throw new Error(`No se encontraron losas en ${Layer.name(layers.slabs)}.`);
    const [wallsX,wallsY,columns]=await Promise.all([
      sources.wallsX.resolve(query),sources.wallsY.resolve(query),
      layers.columns&&Layer.name(layers.columns)?new ByLayer(layers.columns).resolve(query):Promise.resolve([]),
    ]);
    if(!wallsX.length&&!wallsY.length)throw new Error('No se encontraron muros en las capas indicadas.');
    const eligible=new Set(columns.map(column=>column.handle));
    const factor=materials.concreteElasticModulus/materials.masonryElasticModulus;
    const limiter=(thickness,available)=>Math.min(available/2,Math.max(6*thickness,available/4));
    const sectionsX=WallFusionService.fuseAllWithEndSections(wallsX,wallsY,columns,eligible,limiter,factor);
    const sectionsY=WallFusionService.fuseAllWithEndSections(wallsY,wallsX,columns,eligible,limiter,factor);

    await TributaryAreaDrawer.draw(drawing,areas,{
      position:offsets.tributary??{},
      plan:{enabled:true,layers:['wallsX','wallsY','lintels','columns','sills'].map(key=>layers[key]).filter(Boolean)},
      boundary:{enabled:true,layer:'SALIDA_AREAS',color:7},
      hatch:{enabled:true,colors:'categorical'},
      labels:{enabled:true,height:0.12,decimals:3,unit:'m²'},
    },query);
    await WallFusionDrawer.draw(drawing,sectionsX,{layer:'SALIDA_SECCIONES_X',color:1,...offsets.sectionsX});
    await WallFusionDrawer.draw(drawing,sectionsY,{layer:'SALIDA_SECCIONES_Y',color:3,...offsets.sectionsY});
    for(const warning of areas.warnings)console.warn(warning);
    console.log(`Dibujados ${areas.slabs.length} paños, ${sectionsX.length} secciones X y ${sectionsY.length} secciones Y.`);
    return {areas,sectionsX,sectionsY};
  }finally{
    await transport.close();
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw new Error('Uso: node areas-y-secciones.mjs ruta/configuracion.json');
  const config=JSON.parse((await readFile(process.argv[2],'utf8')).replace(/^\uFEFF/,''));
  await dibujarAreasYSecciones(config);
}
