import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
export interface NodeWorkerRequest {
    readonly executable: string;
    readonly script: string;
    readonly workingDirectory: string;
    readonly input: string;
    readonly timeoutMs: number;
}
export interface NodeWorkerOutput {
    readonly code: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly inputError?: string;
}
/** Process transport port: it knows nothing about structural models or result protocols. */
export interface WorkerProcess {
    execute(request: NodeWorkerRequest): Promise<NodeWorkerOutput>;
}
/** Owns startup, stdio and lifecycle. Drain stderr before reporting a broken input pipe. */
export class NodeWorkerProcess implements WorkerProcess {
    async execute(request: NodeWorkerRequest): Promise<NodeWorkerOutput> {
        for (const [label, path] of [['runtime Node', request.executable], ['worker', request.script]] as const) {
            try {
                await access(path);
            }
            catch {
                throw new Error('No se encontró el ' + label + ': ' + path + '. Recompila la aplicación; su distribución debe incluir este archivo.');
            }
        }
        if (!Number.isFinite(request.timeoutMs) || request.timeoutMs <= 0)
            throw new RangeError('Invalid worker timeout');
        return new Promise((resolve, reject) => {
            const env = { ...process.env };
            delete env.ELECTRON_RUN_AS_NODE;
            const child = spawn(request.executable, [request.script], { cwd: request.workingDirectory, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
            let stdout = '', stderr = '', inputError: string | undefined, settled = false, timedOut = false;
            const finish = (action: () => void) => { if (settled)
                return; settled = true; clearTimeout(timer); action(); };
            const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, request.timeoutMs);
            child.stdout.setEncoding('utf8');
            child.stderr.setEncoding('utf8');
            child.stdout.on('data', chunk => { stdout += String(chunk); });
            child.stderr.on('data', chunk => { stderr += String(chunk); });
            // EOF/EPIPE is often secondary: the process may already have printed its real startup failure.
            child.stdin.on('error', error => { inputError = error.message; });
            child.once('error', error => finish(() => reject(new Error('No se pudo iniciar Node (' + request.executable + '): ' + error.message))));
            child.once('close', (code, signal) => finish(() => { if (timedOut)
                reject(new Error('El proceso de análisis excedió el tiempo máximo de ' + request.timeoutMs / 1000 + ' s.'));
            else
                resolve({ code, signal, stdout, stderr, ...(inputError ? { inputError } : {}) }); }));
            child.stdin.end(request.input);
        });
    }
}
