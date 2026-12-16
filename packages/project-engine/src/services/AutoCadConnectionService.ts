import {autoCadDrawingUnit,autoCadInsunits} from './AutoCadDrawingUnits.js';
import type {CadTarget} from './GeometrySession.js';
import {AutoCad,CadBridgeDiscovery} from '@app-alba/autocad-client';
import {AutoCadAnalysisGeometry} from '@app-alba/autocad-client/analysis';
import {AutoCadLayerStyles} from './AutoCadLayerStyles.js';
import type {GeometrySession} from './GeometrySession.js';
import type {CadImportContext,CadConnectionState} from '../shared/contracts.js';
type Client=Pick<AutoCad,'connection'|'connect'|'close'|'documents'|'forDocument'>;
/** The AutoCAD a connection is made to: undefined, the only bridge there is. */
type Bridge={processId:number;instanceId:string};
const AMBIGUOUS=/Multiple CAD bridges exist/;
/** Owns one CAD transport. Work gets a fresh document scope; no model subscriptions. */
/** How a drawing takes a dimension style: as the AutoCAD dimension style of that name, with the look given. */
type DocumentObject={get<T>(name:string):Promise<T>;set(values:Record<string,unknown>):Promise<unknown>;call<T>(name:string,...args:unknown[]):Promise<T>};
const dimensionStyleOf=(scope:{styles:{dimensions:Pick<import('cad-ts').CadDimensionStyles,'define'>};doc:DocumentObject}):CadTarget['dimensionStyle']=>
  async(name,style)=>{
   await scope.styles.dimensions.define(name,{decimalPlaces:style.decimals,textHeight:style.textHeight,
    // Oblique strokes take the place of the arrowheads when their size is above zero.
    arrowSize:style.endSize,tickSize:style.ends==='ticks'?style.endSize:0,dimensionLineExtension:style.dimensionLineExtension,
    extensionLineExtension:style.extensionLineExtension,extensionLineOffset:style.extensionLineOffset,textGap:style.textGap,
    textAboveLine:style.textAboveLine,textAlignedWithLine:style.textAlignedWithLine,textInside:style.textInside});
   if(style.units)await dimensionUnits(scope.doc,name,style.units);
  };
/**
 * The project's unit on a dimension style: DIMLFAC turns the drawing's unit into it and DIMPOST writes its symbol after
 * the value. AutoCAD keeps them in the style through the document's variables: the style made current, the variables
 * set, the style taking them (CopyFrom), and the style the drawing had current made so again.
 */
async function dimensionUnits(doc:DocumentObject,name:string,{lengthFactor,suffix}:{lengthFactor:number;suffix:string}):Promise<void>{
 const style=await (await doc.get<DocumentObject>('DimStyles')).call<DocumentObject>('Item',name),previous=await doc.get<DocumentObject>('ActiveDimStyle');
 await doc.set({ActiveDimStyle:style});
 try{
  await doc.call('SetVariable','DIMLFAC',lengthFactor);
  await doc.call('SetVariable','DIMPOST',suffix?`<> ${suffix}`:'');
  await style.call('CopyFrom',doc);
 }finally{await doc.set({ActiveDimStyle:previous});}
}

/** The weights AutoCAD's lineweight enum takes, in hundredths of a millimetre: a layer's is the nearest of them. */
const LINEWEIGHTS=[0,5,9,13,15,18,20,25,30,35,40,50,53,60,70,80,90,100,106,120,140,158,200,211] as const;
export const autoCadLineweight=(hundredths:number)=>LINEWEIGHTS.reduce((best,value)=>Math.abs(value-hundredths)<Math.abs(best-hundredths)?value:best,LINEWEIGHTS[0]);
type LookScope={doc:{get<T>(name:string):Promise<T>;call<T>(name:string,...args:unknown[]):Promise<T>};layers:{get(name:string):Promise<{set(values:Record<string,unknown>):Promise<unknown>}>}};
/** A layer's weight and linetype, through the drawing's own objects; a linetype it lacks loaded from acadiso.lin first. */
const layerLookOf=(scope:LookScope):NonNullable<CadTarget['layerLook']>=>async(name,{lineweight,linetype})=>{
  if(linetype){
   const linetypes=await scope.doc.get<{call(name:string,...args:unknown[]):Promise<unknown>}>('Linetypes');
   await linetypes.call('Item',linetype).catch(()=>linetypes.call('Load',linetype,'acadiso.lin'));
  }
  const values:Record<string,unknown>={...(lineweight===undefined?{}:{Lineweight:autoCadLineweight(lineweight)}),...(linetype?{Linetype:linetype}:{})};
  if(Object.keys(values).length)await (await scope.layers.get(name)).set(values);
 };
const linetypeScaleOf=(scope:LookScope):NonNullable<CadTarget['linetypeScale']>=>async(scale)=>{await scope.doc.call('SetVariable','LTSCALE',scale);};

/** How long a request of AutoCAD may take: plotting a large sheet to PDF takes far longer than drawing. */
const REQUEST_TIMEOUT_MS=120000;

export class AutoCadConnectionService {
 private client:Client|undefined;
 private catalog:CadImportContext={state:'disconnected',layers:[]};
 private tail:Promise<unknown>=Promise.resolve();
 constructor(
  private readonly create:(bridge?:Bridge)=>Client=(bridge)=>new AutoCad({connectTimeoutMs:3000,requestTimeoutMs:REQUEST_TIMEOUT_MS,...(bridge??{})}),
  private readonly bridges:()=>readonly {processId:number;id:string}[]=()=>CadBridgeDiscovery.list(),
 ){}
 private queue<T>(work:()=>Promise<T>):Promise<T>{const result=this.tail.then(work);this.tail=result.catch(()=>{});return result;}
 state():CadConnectionState {const state=this.client?.connection.state;return state==='connected'?'connected':state==='connecting'?'connecting':'disconnected';}
 private async connected():Promise<Client>{
  if(this.state()==='connected')return this.client!;
  await this.client?.close();this.client=undefined;
  const client=await this.open(undefined).catch(async(error:unknown)=>{
   if(!(error instanceof Error&&AMBIGUOUS.test(error.message)))throw error;
   return this.onlyLive();
  });
  this.client=client;return client;
 }
 private async open(bridge:Bridge|undefined):Promise<Client>{
  const client=this.create(bridge);
  try{await client.connect();return client;}catch(error){await client.close().catch(()=>{});throw error;}
 }
 /**
  * Several bridges are registered when an AutoCAD closed without removing its own and Windows gave its process number
  * to another program: that one no longer answers with its credentials. The one that does is the AutoCAD open.
  */
 private async onlyLive():Promise<Client>{
  const live:Client[]=[];
  for(const bridge of this.bridges()){
   const client=await this.open({processId:bridge.processId,instanceId:bridge.id}).catch(()=>undefined);
   if(client)live.push(client);
  }
  if(live.length===1)return live[0]!;
  await Promise.all(live.map(client=>client.close().catch(()=>{})));
  throw new Error(live.length?`Hay ${live.length} AutoCAD con el puente activo: deja abierto solo uno, o ejecuta STARTBRIDGE solo en el que vas a usar.`:'Ningún AutoCAD responde. Carga la DLL y ejecuta STARTBRIDGE.');
 }
 /** The drawing chosen to read from, by id: one of those open; none, the active one. */
 private chosen:string|undefined;
 /** The drawing read from: the one chosen while it is open, else the active one; with every drawing open. */
 private async readFrom(client:Client):Promise<{document:{id:string;name:string};documents:{id:string;name:string;active:boolean}[]}>{
  const documents=await client.documents.list(),document=documents.find(item=>item.id===this.chosen)??documents.find(item=>item.active)??await client.documents.current();
  return {document:{id:document.id,name:document.name},documents};
 }
 context(action:'connect'|'refresh'|'disconnect'|'snapshot',documentId?:string):Promise<CadImportContext>{
  if(action==='snapshot')return Promise.resolve(this.state()==='connected'?{...this.catalog,state:'connected'}:{state:this.state(),layers:[]});
  return this.queue(async()=>{
  if(action==='disconnect'){await this.client?.close();this.client=undefined;return {state:'disconnected',layers:[]};}
  if(action==='connect')await this.connected();
  if(this.state()!=='connected')return {state:'disconnected',layers:[]};
  if(documentId!==undefined)this.chosen=documentId||undefined;
  const client=this.client!,{document,documents}=await this.readFrom(client);
  const scope=client.forDocument(document.id);
  const [layers,insunits]=await Promise.all([scope.layers.getAll(),scope.doc.call<number>('GetVariable','INSUNITS')]);
  const drawingUnit=autoCadDrawingUnit(insunits);
  this.catalog={state:'connected',insunits,...(drawingUnit?{drawingUnit}:{}),document,documents,layers:layers.map(layer=>layer.name).sort((a,b)=>a.localeCompare(b))};
  return this.catalog;
 });}
 /** Work on the drawing read from: the one chosen among those open, or else the active one. */
 readonly importSession:GeometrySession=work=>this.queue(async()=>{
  const client=await this.connected(),{document}=await this.readFrom(client),scope=client.forDocument(document.id);
  return work({query:new AutoCadAnalysisGeometry(scope),drawing:scope.drawing,layerStyles:new AutoCadLayerStyles(scope.layers),recolor:(layer,color)=>scope.layers.update(layer,{color})});
 });
 readonly session:GeometrySession=work=>this.queue(async()=>{
  const client=await this.connected(),document=await client.documents.current(),scope=client.forDocument(document.id);
  return work({query:new AutoCadAnalysisGeometry(scope),drawing:scope.drawing,layerStyles:new AutoCadLayerStyles(scope.layers),recolor:(layer,color)=>scope.layers.update(layer,{color}),layers:async()=>(await scope.layers.getAll()).map(layer=>layer.name),dimensionStyle:dimensionStyleOf(scope),textStyle:(name,font)=>scope.styles.text.define(name,font),layerLook:layerLookOf(scope),linetypeScale:linetypeScaleOf(scope),plot:scope.plot});
 });
 /**
  * Work on a drawing of its own: a new one in the unit given, saved to the path and closed, so the drawing the
  * project was read from is left as it was.
  */
 toFile<T>(path:string,unit:NonNullable<CadImportContext['drawingUnit']>,work:(target:CadTarget)=>Promise<T>):Promise<T>{return this.queue(async()=>{
  const client=await this.connected();
  await client.documents.newDrawing();
  const document=await client.documents.current(),scope=client.forDocument(document.id);
  try{
   await scope.doc.call('SetVariable','INSUNITS',autoCadInsunits(unit));
   const result=await work({drawing:scope.drawing,layers:async()=>(await scope.layers.getAll()).map(layer=>layer.name),recolor:(layer,color)=>scope.layers.update(layer,{color}),dimensionStyle:dimensionStyleOf(scope),textStyle:(name,font)=>scope.styles.text.define(name,font),layerLook:layerLookOf(scope),linetypeScale:linetypeScaleOf(scope),plot:scope.plot});
   await client.documents.saveDrawing(path);
   return result;
  }finally{await client.documents.closeDrawing(false);}
 });}
 /** Work on a new drawing in the unit given, left open in AutoCAD and unsaved: the drawing open before is left as it was. */
 inNewDrawing<T>(unit:NonNullable<CadImportContext['drawingUnit']>,work:(target:CadTarget)=>Promise<T>):Promise<T>{return this.queue(async()=>{
  const client=await this.connected();
  await client.documents.newDrawing();
  const document=await client.documents.current(),scope=client.forDocument(document.id);
  await scope.doc.call('SetVariable','INSUNITS',autoCadInsunits(unit));
  return work({drawing:scope.drawing,layers:async()=>(await scope.layers.getAll()).map(layer=>layer.name),recolor:(layer,color)=>scope.layers.update(layer,{color}),dimensionStyle:dimensionStyleOf(scope),layerLook:layerLookOf(scope)});
 });}
 close():Promise<void>{return this.queue(async()=>{await this.client?.close();this.client=undefined;});}
}
