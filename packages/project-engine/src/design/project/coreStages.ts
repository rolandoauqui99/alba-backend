import { jobRequirements } from './jobs.js';
import type { StageSpec } from './stageSpec.js';

/**
 * The stages every structure goes through, whatever it is made of: its plan, its weights, its model, its seismic
 * analysis and its documents. They depend on one another only: a module's stage that goes between two of them says
 * so itself (`precedes`), as the E.070 checks of a project with masonry do, and is passed over in any other.
 */
export const CORE_STAGES: readonly StageSpec[] = [
  {id:'geometry',number:1,title:'Modelo',job:'geometry',
   outcome:document=>jobRequirements(document,'geometry').length?'fail':'pass'},
  {id:'metering',number:3,title:'Metrados',dependsOn:'geometry',job:'metering'},
  { id: 'model', number: 5, title: 'Generación del modelo estructural',dependsOn:'metering', job: 'model' },
  {
    id: 'seismic', number: 6, title: 'Análisis sísmico', dependsOn: 'model', job: 'analysis',
    outcome: (document) => {
      const result = document.jobs.analysis?.data;
      return result?.engines.some((engine) => engine.cases.some((loadCase) => !loadCase.converged)) ? 'fail' : undefined;
    },
  },
  { id: 'documentation', number: 10, title: 'Documentación', dependsOn: 'seismic', job: 'documentation' },
];
