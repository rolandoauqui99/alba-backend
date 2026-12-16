export {validateProjectReports,type ProjectReportOptions} from '@app-alba/reporting';
/** Excel is an optional operation of the application flow, loaded only when requested. */
export async function exportProjectWorkbook(...args:Parameters<typeof import('@app-alba/report-excel').exportProjectWorkbook>):Promise<string>{
  const {exportProjectWorkbook:exporter}=await import('@app-alba/report-excel');
  return exporter(...args);
}
