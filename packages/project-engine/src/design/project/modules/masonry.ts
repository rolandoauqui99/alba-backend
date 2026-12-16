import { ruleOutcome } from '../stageSpec.js';
import { finalRecords } from '../confinementResults.js';
import type { StructuralModule } from './contracts.js';

/** Confined masonry by RNE E.070 (2006): the design stages the application had, as they were. */
export const MASONRY_MODULE: StructuralModule = {
  id: 'masonry',
  name: 'Albañilería',
  norm: { code: 'E.070', edition: '2006' },
  materials: ['masonry'],
  capabilities: [
    { id: 'density', label: 'Densidad de muros y espesor mínimo', status: 'available' },
    { id: 'axial', label: 'Esfuerzo axial', status: 'available' },
    { id: 'shear', label: 'Corte local y global, agrietamiento', status: 'available' },
    { id: 'confinement', label: 'Elementos de confinamiento, dinteles y soleras', status: 'available' },
    { id: 'complementary', label: 'Parapetos fuera del plano y caja de escalera', status: 'available' },
    { id: 'partitions', label: 'Muros no portantes', status: 'unavailable', detail: 'Falta su modelo: el proyecto no distingue tabiques. Las cimentaciones están en Diseñar, Cimentación.' },
  ],
  // The seismic analysis reports the E.070 axial check of the metered loads: current when it is.
  evidence: { analysis: ['verification'] },
  stages: [
    {
      id: 'structuring', number: 2, title: 'Densidad de muros', dependsOn:'geometry', precedes: 'metering', job: 'structuring',
      outcome: (document) => {
        const result = document.jobs.structuring?.data;
        return result ? ruleOutcome([...result.density.map((item) => item.result.status), ...result.thickness.map((item) => item.result.status)]) : undefined;
      },
    },
    {
      id: 'loads', number: 4, title: 'Verificación axial', dependsOn: 'metering', precedes: 'model', job: 'verification',
      outcome: (document) => {
        const result = document.jobs.verification?.data;
        // E.070 axial stress governs at the first story, which carries the accumulated service loads.
        return result ? ruleOutcome(result.axial.map((item) => item.result.status)) : undefined;
      },
    },
    {id:'moderate',number:7,title:'Verificación de corte',dependsOn:'seismic',job:'local-shear',
     outcome:document=>{const result=document.jobs['local-shear']?.data;return result?.global?ruleOutcome([...result.summary,...result.global.summary].map(row=>row.result.status)):undefined;}},
    {
      id: 'confinement', number: 8, title: 'Diseño de confinamientos', dependsOn: 'moderate', manual: true, job: 'confinement',
      outcome: (document) => {
        const elements = finalRecords(document.jobs.confinement?.data.elements ?? []);
        if (elements.some((element) => element.status === 'REJECTED')) return 'fail';
        return elements.length && elements.every((element) => element.status === 'VERIFIED') ? 'pass' : undefined;
      },
    },
    {
      // Read live from the project and its seismic analysis: the roof's parapets out of plane and its stair box.
      id: 'complementary', number: 9, title: 'Verificaciones complementarias', dependsOn: 'confinement',
    },
  ],
};
