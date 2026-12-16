import type { ProgressReport } from '../shared/contracts.js';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { COMPUTE_METHODS, type BuiltFileKind, type ComputeMethod, type RuntimeInfo, type Workbook, type WorkbookTable } from '../shared/contracts.js';
import type { AlbaBackend } from '../backend/AlbaBackend.js';
import { AnalysisQueue } from './AnalysisQueue.js';
import { BackendSessions, SessionsFull } from './BackendSessions.js';

export interface AlbaServerOptions {
  /** The interface built for the browser, served as it is. */
  webRoot: string;
  createBackend(): AlbaBackend;
  runtime: RuntimeInfo;
  /** The key the server asks for, if any: every request then carries it. */
  token: string | undefined;
  maxBodyBytes: number;
  concurrentAnalyses: number;
  sessionIdleMs: number;
  maxSessions: number;
}

/** What runs an OpenSees process or a design worker: one core each, for as long as it lasts. */
const ANALYSES: ReadonlySet<ComputeMethod> = new Set<ComputeMethod>(['prepareStructuralModel', 'runStructuralAnalysis', 'diaphragmStiffness', 'runTimeHistory', 'runPushover', 'floorMotion', 'runMasonryDesign', 'runMasonryDesignBatch']);
const METHODS: ReadonlySet<string> = new Set(COMPUTE_METHODS);
const FILES: Readonly<Record<BuiltFileKind, (backend: AlbaBackend, payload: unknown) => Promise<Uint8Array>>> = {
  'table-workbook': (backend, payload) => backend.files.tableWorkbook(payload as WorkbookTable),
  workbook: (backend, payload) => backend.files.workbook(payload as Workbook),
  'calculation-report': (backend, payload) => backend.files.calculationReport((payload as { document: import('@app-alba/calculation-report').ReportDocument }).document),
};
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
};

class HttpError extends Error { public constructor(public readonly status: number, message: string) { super(message); } }

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/**
 * The interface for a browser, and the same backend the desktop application runs, over HTTP: a call answers with a
 * line of JSON for each line of progress and one for its result, so a long analysis reports as it goes.
 */
export function createAlbaServer(options: AlbaServerOptions): { server: Server; close(): Promise<void> } {
  const sessions = new BackendSessions(options.createBackend, { idleMs: options.sessionIdleMs, max: options.maxSessions });
  const queue = new AnalysisQueue(options.concurrentAnalyses);
  const webRoot = resolve(options.webRoot);

  const authorized = (request: IncomingMessage) => {
    if (!options.token) return true;
    const given = Buffer.from(request.headers.authorization?.replace(/^Bearer\s+/i, '') ?? ''), expected = Buffer.from(options.token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const sessionOf = (request: IncomingMessage) => {
    const id = request.headers['x-alba-session'];
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) throw new HttpError(400, 'Falta la sesión de la página.');
    return id;
  };
  const body = async (request: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > options.maxBodyBytes) throw new HttpError(413, `El pedido excede ${Math.round(options.maxBodyBytes / 1048576)} MB.`);
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; } catch { throw new HttpError(400, 'El pedido no es JSON válido.'); }
  };

  const call = async (request: IncomingMessage, response: ServerResponse, method: string) => {
    if (!METHODS.has(method)) throw new HttpError(404, `${method} no está disponible en este servidor.`);
    const args = await body(request), id = sessionOf(request);
    if (!Array.isArray(args)) throw new HttpError(400, 'Los argumentos deben ser una lista.');
    response.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const line = (value: object) => { if (!response.writableEnded) response.write(`${JSON.stringify(value)}\n`); };
    // The page reads its lines of progress as text.
    const progress = (report: ProgressReport) => line({ progress: typeof report === 'string' ? report : report.message });
    try {
      const result = await sessions.use(id, (backend) => {
        const work = () => backend.call(method as ComputeMethod, args, progress);
        return ANALYSES.has(method as ComputeMethod) ? queue.run(work, (ahead) => progress(`En cola: ${ahead} análisis antes que este.`)) : work();
      });
      line({ result: result ?? null });
    } catch (error) {
      line({ error: message(error) });
    }
    response.end();
  };

  const file = async (request: IncomingMessage, response: ServerResponse, kind: string) => {
    const build = FILES[kind as BuiltFileKind];
    if (!build) throw new HttpError(404, `No se generan archivos ${kind}.`);
    const payload = await body(request);
    const bytes = await sessions.use(sessionOf(request), (backend) => build(backend, payload));
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.byteLength, 'cache-control': 'no-store' });
    response.end(bytes);
  };

  /** The interface's files; any other path is a page of it, which the interface itself routes. */
  const page = async (response: ServerResponse, pathname: string) => {
    let path = resolve(webRoot, `.${normalize(decodeURIComponent(pathname))}`);
    if (path !== webRoot && !path.startsWith(webRoot + sep)) throw new HttpError(403, 'Ruta no permitida.');
    const found = await stat(path).catch(() => undefined);
    if (!found?.isFile()) path = join(webRoot, 'index.html');
    const content = await readFile(path).catch(() => { throw new HttpError(404, 'La interfaz web no está compilada: ejecuta npm run build:web.'); });
    const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type, 'cache-control': path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    response.end(content);
  };

  const server = createServer((request, response) => {
    void (async () => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname.startsWith('/api/')) {
        if (!authorized(request)) throw new HttpError(401, 'Clave de acceso incorrecta.');
        const [, , route, name] = pathname.split('/');
        if (route === 'runtime' && request.method === 'GET') { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(options.runtime)); return; }
        if (request.method !== 'POST' || !name) throw new HttpError(405, 'Método no permitido.');
        if (route === 'call') return call(request, response, name);
        if (route === 'file') return file(request, response, name);
        throw new HttpError(404, 'Ruta desconocida.');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'Método no permitido.');
      return page(response, pathname);
    })().catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : error instanceof SessionsFull ? 503 : 500;
      if (!response.headersSent) response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(message(error));
    });
  });
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;

  return { server, close: async () => { await new Promise<void>((done) => server.close(() => done())); await sessions.close(); } };
}
