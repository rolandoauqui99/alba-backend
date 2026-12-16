#!/usr/bin/env node
/**
 * The backend over HTTP, for an interface of its own: `POST /api/call/<method>` with the arguments as a JSON array
 * (header `x-alba-session` keeps a project's state between calls) answers a line of JSON per progress report and one
 * with the result; `POST /api/file/<kind>` builds a file. ALBA_HOST, ALBA_PORT and ALBA_TOKEN configure it.
 */
import { readFileSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { createAlbaBackend } from './backend/AlbaBackend.js';
import { createAlbaServer } from './server/AlbaServer.js';
import { packageRuntimePaths } from './runtime.js';

const number = (name: string, fallback: number) => { const value = Number(process.env[name]); return Number.isFinite(value) && value > 0 ? value : fallback; };
const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const paths = packageRuntimePaths({ userData: process.env.ALBA_DATA_DIR ?? join(homedir(), '.app-alba-server') });
const host = process.env.ALBA_HOST ?? '127.0.0.1', port = number('ALBA_PORT', 5190), token = process.env.ALBA_TOKEN?.trim() || undefined;
if (!token && host !== '127.0.0.1' && host !== 'localhost') console.warn('[alba] ALBA_TOKEN no está definido: cualquiera que alcance el servidor puede usarlo.');

const { server, close } = createAlbaServer({
  // An interface of its own may be served from here; without one, only the API answers.
  webRoot: process.env.ALBA_WEB_ROOT ?? join(paths.userData, 'web'),
  createBackend: () => createAlbaBackend({ paths, integrations: false }),
  runtime: { appVersion: version, nodeVersion: process.versions.node, platform: process.platform },
  token,
  maxBodyBytes: number('ALBA_MAX_BODY_MB', 256) * 1048576,
  concurrentAnalyses: number('ALBA_CONCURRENT_ANALYSES', Math.max(1, Math.floor(availableParallelism() / 2))),
  sessionIdleMs: number('ALBA_SESSION_IDLE_MINUTES', 60) * 60_000,
  maxSessions: number('ALBA_MAX_SESSIONS', 20),
});
server.listen(port, host, () => console.log(`[alba] API de ALBA en http://${host}:${port}/api`));
const stop = () => { void close().finally(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
