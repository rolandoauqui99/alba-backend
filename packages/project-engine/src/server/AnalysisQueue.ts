/**
 * How many analyses run at once on the server, each an OpenSees process or a design worker that takes a core for
 * as long as it lasts; the others wait their turn, in the order they came, and are told how many are ahead.
 */
export class AnalysisQueue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  public constructor(private readonly concurrency: number) {
    if (!(concurrency >= 1)) throw new RangeError('Debe poder correr al menos un análisis a la vez.');
  }

  public async run<T>(work: () => Promise<T>, waitingFor: (ahead: number) => void): Promise<T> {
    if (this.running >= this.concurrency) {
      waitingFor(this.waiting.length + 1);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else this.running++;
    try { return await work(); } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.running--;
    }
  }
}
