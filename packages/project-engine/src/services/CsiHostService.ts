import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { connectToEtabs, connectToSap2000, type ConnectedEtabsClient, type ConnectedSap2000Client } from 'csi-ts';
import { connectToSafe, type ConnectedSafeClient } from 'csi-ts/safe';
import type { DesktopActionResult } from '../shared/contracts.js';
import type { RuntimePaths } from './RuntimePaths.js';

/** What the bridge host needs to start, the same for every CSI product; and the installation to open, where one is chosen. */
interface HostOptions { hostExecutablePath: string; authToken: string; startupTimeoutMs: number; requestTimeoutMs: number; program?: string }
/** A CSI product reached through the csi-ts bridge host: its name, its own token and how to connect to it. */
export interface CsiProduct<C> {
  label: string; tokenFile: string; connect(options: HostOptions): Promise<C>;
  /** A cheap call that fails when the program behind a kept connection is gone. */
  alive?(client: C): Promise<unknown>;
}
type CsiClient = { close(): void; capabilities: { productVersion: string; apiFileVersion: string } };

export const ETABS_PRODUCT: CsiProduct<ConnectedEtabsClient> = { label: 'ETABS', tokenFile: 'etabs-bridge.token', alive: (client) => client.sapModel.getVersion(),
  connect: ({ program, ...options }) => connectToEtabs({ ...options, ...(program ? { etabsExecutablePath: program } : {}) }) };
export const SAP2000_PRODUCT: CsiProduct<ConnectedSap2000Client> = { label: 'SAP2000', tokenFile: 'sap2000-bridge.token', alive: (client) => client.sapModel.getVersion(),
  connect: ({ program, ...options }) => connectToSap2000({ ...options, ...(program ? { sap2000ExecutablePath: program } : {}) }) };
/** Always a SAFE of its own: an export starts a new model, so it must never reach one the user has open. */
export const SAFE_PRODUCT: CsiProduct<ConnectedSafeClient> = { label: 'SAFE', tokenFile: 'safe-bridge.token',
  connect: ({ program, ...options }) => connectToSafe({ ...options, mode: 'new', ...(program ? { safeExecutablePath: program } : {}) }) };

/**
 * One persistent connection to a CSI product through the bridge host: opened on first use, kept until the app quits,
 * the program is closed or another of its installations is chosen.
 */
export class CsiHostService<C extends CsiClient> {
  private client: C | undefined;
  /** The installation the kept connection opened; undefined for the one Windows has registered. */
  private program: string | undefined;
  private pendingConnection: Promise<C> | undefined;

  /** @param installation The executable of the installation to open, where the engineer chose one. */
  public constructor(private readonly paths: RuntimePaths, private readonly product: CsiProduct<C>, private readonly installation: () => Promise<string | undefined> = async () => undefined) {}

  public async connect(): Promise<C> {
    const program = await this.installation();
    // A program closed since the last use leaves its connection dead, and another installation chosen leaves it the wrong
    // one: drop it and open the program anew.
    if (this.client && program === this.program && await this.isAlive(this.client)) return this.client;
    this.close();
    if (this.pendingConnection) return this.pendingConnection;
    const executable = this.paths.etabsHostCandidates.find((candidate) => existsSync(candidate));
    if (!executable) throw new Error('No se encontró EtabsRealtimeBridge.Host.exe. Compila ETABS.Host en x64 Release.');
    this.pendingConnection = this.product.connect({ hostExecutablePath: executable, authToken: this.token(), startupTimeoutMs: 60_000, requestTimeoutMs: 120_000, ...(program ? { program } : {}) });
    try {
      this.client = await this.pendingConnection;
      this.program = program;
      return this.client;
    } finally {
      this.pendingConnection = undefined;
    }
  }

  public async launch(): Promise<DesktopActionResult> {
    try {
      const client = await this.connect();
      return { ok: true, message: `${this.product.label} ${client.capabilities.productVersion} conectado. API ${client.capabilities.apiFileVersion}.` };
    } catch (error) {
      return { ok: false, message: `No se pudo iniciar ${this.product.label} Host: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  private async isAlive(client: C): Promise<boolean> {
    if (!this.product.alive) return true;
    try {
      await this.product.alive(client);
      return true;
    } catch {
      return false;
    }
  }

  public close(): void {
    const client = this.client;
    this.client = undefined;
    try { client?.close(); } catch { /* a dead connection has nothing left to close */ }
  }

  /** A token of its own per product, kept between sessions with the user's data. */
  private token(): string {
    const path = resolve(this.paths.userData, this.product.tokenFile);
    if (existsSync(path)) {
      const token = readFileSync(path, 'utf8').trim();
      if (token) return token;
    }
    mkdirSync(this.paths.userData, { recursive: true });
    const token = randomBytes(32).toString('hex');
    writeFileSync(path, token, { encoding: 'utf8', mode: 0o600 });
    return token;
  }
}
