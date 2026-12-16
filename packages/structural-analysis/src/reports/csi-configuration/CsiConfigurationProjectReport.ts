import type {EtabsClient} from 'csi-ts';
import type {CsiConfigurationReportOptions} from '@app-alba/reporting';
import type {SpatialStructuralAnalysisStrategy,SpatialStructuralModel} from '@app-alba/structural-core';

/** Adapter between a live engine and independent readback/Word modules. */
export class CsiConfigurationProjectReport {
  async export(client:EtabsClient,engine:'etabs'|'sap2000',options:CsiConfigurationReportOptions) {
    const [{CsiConfigurationReader},{CsiConfigurationWordExporter}]=await Promise.all([import('@app-alba/csi-engine'),import('@app-alba/report-word')]);
    const snapshot=await new CsiConfigurationReader(client,engine).read(options.tableKeys);
    return new CsiConfigurationWordExporter().export(snapshot,options);
  }
}

/** Decorates execution without coupling the solver to documents. */
export class ReportingStructuralStrategy implements SpatialStructuralAnalysisStrategy {
  constructor(private readonly inner:SpatialStructuralAnalysisStrategy,private readonly report:()=>Promise<void>) {}
  get engine(){return this.inner.engine;}
  async analyze(model:SpatialStructuralModel) {
    const result=await this.inner.analyze(model);
    await this.report();
    return result;
  }
}
