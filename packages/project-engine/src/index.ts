/**
 * ALBA without its interface. The backend (`createAlbaBackend`) runs every computation of the application by name;
 * `createAlbaServer` serves it over HTTP. The modules of `design/` are the project document and its design steps, for
 * a host that calls them directly: import them by path, `@app-alba/project-engine/design/...`.
 */
export { createAlbaBackend, type AlbaBackend, type AlbaBackendOptions, type FileBuilders, type Progress } from './backend/AlbaBackend.js';
export { createAlbaServer } from './server/AlbaServer.js';
export { packageRuntimePaths } from './runtime.js';
export type { RuntimePaths } from './services/RuntimePaths.js';
export { createProjectDocument, parseProjectDocument, type ProjectDocument, type ProjectSettings } from './design/project/ProjectDocument.js';
export { calculationReport } from './design/workspace/calculationReport/calculationReport.js';
export { REPORT_CHAPTERS, type ReportChapterId } from './design/workspace/calculationReport/chapters.js';
export { BACKEND_CHANNELS, COMPUTE_CHANNELS, INTEGRATION_CHANNELS, type BackendMethod } from './shared/contracts.js';
