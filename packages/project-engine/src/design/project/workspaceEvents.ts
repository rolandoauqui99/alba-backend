import type { InputSection, JobId, ProjectDocument } from './ProjectDocument.js';
/** Events describe accepted changes, never request execution of a solver. */
export interface WorkspaceEvents {
    'inputs-changed': {
        sections: readonly InputSection[];
    };
    'results-changed': {
        jobs: readonly JobId[];
    };
    'jobs-affected': {
        jobs: readonly JobId[];
    };
    'document-replaced': {
        document: ProjectDocument;
    };
    'document-changed': {
        document: ProjectDocument;
    };
}
