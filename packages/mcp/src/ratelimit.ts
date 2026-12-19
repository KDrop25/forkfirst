/** Tool calls one user may make per minute. */
export const CALLS_PER_MINUTE = 60;

/**
 * Sliding one-minute window per key. It lives in the memory of one Node process, which is fine while the MCP
 * server runs as a single process behind Caddy. Multiple processes would each allow the full limit.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly opts: { limit: number; windowMs: number; now?: () => number } = {
      limit: CALLS_PER_MINUTE,
      windowMs: 60_000,
    },
  ) {}

  /** Records a call if the key is under its limit. Returns the seconds to wait when it is not. */
  hit(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const now = this.opts.now ? this.opts.now() : Date.now();
    const cutoff = now - this.opts.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.opts.limit) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.opts.windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.sweep(cutoff);
    return { allowed: true };
  }

  private sweep(cutoff: number): void {
    for (const [key, times] of this.hits) {
      if (!times.some((t) => t > cutoff)) this.hits.delete(key);
    }
  }
}
