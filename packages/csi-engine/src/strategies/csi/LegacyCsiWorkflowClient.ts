import {EtabsClient,ConnectedSap2000Client,CsiCapabilityRegistry,registerEtabsCompatibility} from 'csi-ts';

/**
 * Compatibility boundary for APP-ALBA's older ETABS-shaped workflow writers.
 * This is not the public SAP2000 API: new scripts use ConnectedSap2000Client directly.
 * Every call still uses SAP2000's own negotiated contracts and enum member names;
 * missing ETABS-only functions fail before native execution. Product-specific
 * operations remain in Sap2000ModelAdapter rather than being invented here.
 */
export class LegacyCsiWorkflowClient extends EtabsClient {
  constructor(private readonly source:ConnectedSap2000Client){
    const registry=new CsiCapabilityRegistry({request:<T>(message:import('csi-ts').EtabsRpcMessage)=>
      source.requestApi<T>(message.api,message.method,message.parameters??{},message.id?{id:message.id}:{})},source.capabilities);
    super(registry);registerEtabsCompatibility(this,registry);
  }
  /** Native SAP2000 operations used by the existing platform adapter. */
  requestApi<T>(api:string,method:string,parameters:Record<string,unknown>={}):Promise<T>{return this.source.requestApi<T>(api,method,parameters);}
  /** Checks the real SAP2000 inventory, never an inferred ETABS capability. */
  supports(api:string,method:string):boolean{return this.source.supports(api,method);}
}
