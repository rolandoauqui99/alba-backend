import type { AlbaBackend } from '../backend/AlbaBackend.js';

export interface SessionLimits {
  /** How long a session lasts without a call before its backend, and the model it keeps, is closed. */
  idleMs: number;
  /** How many sessions at once: each keeps its own structural model and results in memory. */
  max: number;
}

/** The server is full: no session can be opened until one closes. */
export class SessionsFull extends Error {}

/**
 * A backend for each session of the page, as the desktop has one for its window: the structural model and the results
 * of one engineer never mix with another's. A session idle long enough is closed; it starts again with its next call.
 */
export class BackendSessions {
  private readonly sessions = new Map<string, { backend: AlbaBackend; used: number; calls: number }>();
  private readonly timer: NodeJS.Timeout;

  public constructor(private readonly create: () => AlbaBackend, private readonly limits: SessionLimits) {
    this.timer = setInterval(() => this.sweep(), Math.min(60_000, limits.idleMs)).unref();
  }

  /** Runs the work with the session's backend, opened if it is not; a session is never closed while it works. */
  public async use<T>(id: string, work: (backend: AlbaBackend) => Promise<T>): Promise<T> {
    let session = this.sessions.get(id);
    if (!session) {
      if (this.sessions.size >= this.limits.max) throw new SessionsFull(`El servidor atiende ya ${this.limits.max} sesiones; inténtalo en unos minutos.`);
      session = { backend: this.create(), used: Date.now(), calls: 0 };
      this.sessions.set(id, session);
    }
    session.calls++;
    session.used = Date.now();
    try { return await work(session.backend); } finally { session.calls--; session.used = Date.now(); }
  }

  public get size(): number { return this.sessions.size; }

  public async close(): Promise<void> {
    clearInterval(this.timer);
    await Promise.all([...this.sessions.values()].map((session) => session.backend.close()));
    this.sessions.clear();
  }

  private sweep(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (session.calls === 0 && now - session.used > this.limits.idleMs) {
        this.sessions.delete(id);
        void session.backend.close();
      }
    }
  }
}
