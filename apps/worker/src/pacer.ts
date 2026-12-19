/**
 * Spaces out search requests and pauses when GitHub reports the quota is nearly gone.
 * One instance is shared by every job in the process so the per-minute ceiling holds.
 */
export class RequestPacer {
  private nextAt = 0;
  private pausedUntil = 0;

  constructor(
    private readonly minIntervalMs: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  isPaused(): boolean {
    return this.now() < this.pausedUntil;
  }

  pauseFor(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + Math.max(0, ms));
  }

  /** Waits until the next request slot. Callers check isPaused() first; this never waits out a pause. */
  async wait(): Promise<void> {
    const start = Math.max(this.nextAt, this.now());
    const delay = start - this.now();
    if (delay > 0) await this.sleep(delay);
    this.nextAt = this.now() + this.minIntervalMs;
  }

  /** Reads x-ratelimit-remaining and x-ratelimit-reset from a response. Pauses until reset when nearly empty. */
  observe(headers: Record<string, string | number | undefined>, floor = 2): void {
    const remaining = headers["x-ratelimit-remaining"];
    const reset = headers["x-ratelimit-reset"];
    if (remaining !== undefined && Number(remaining) <= floor && reset !== undefined) {
      this.pauseFor(Number(reset) * 1000 - this.now());
    }
  }
}
