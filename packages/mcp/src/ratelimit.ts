import { Redis } from "ioredis";

/** Tool calls one user may make per minute. */
export const CALLS_PER_MINUTE = 60;

export type LimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Anything that can count a call against a key. Callers always await it, so either implementation fits. */
export interface RateLimiter {
  hit(key: string): LimitResult | Promise<LimitResult>;
}

/**
 * Sliding one-minute window per key, held in the memory of one Node process. Use it for one process and for
 * tests. With several processes, each would allow the full limit, so production uses ValkeyWindowLimiter.
 */
export class SlidingWindowLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly opts: { limit: number; windowMs: number; now?: () => number } = {
      limit: CALLS_PER_MINUTE,
      windowMs: 60_000,
    },
  ) {}

  /** Records a call if the key is under its limit. Returns the seconds to wait when it is not. */
  hit(key: string): LimitResult {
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

/**
 * Counts calls per window in Valkey. One script does INCR and sets the TTL in one round trip, so the counter
 * never lives without a TTL and every process that shares the Valkey counts against the same limit.
 */
const INCR_WITH_TTL = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n`;

export interface WindowCounter {
  /** Adds one to the key, starting a window of ttlMs when the key is new. Returns the new count. */
  incr(key: string, ttlMs: number): Promise<number>;
}

export function valkeyWindowCounter(client: {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
}): WindowCounter {
  return {
    incr: async (key, ttlMs) => Number(await client.eval(INCR_WITH_TTL, 1, key, String(ttlMs))),
  };
}

/** A fixed window per key, counted in Valkey so it holds across processes. Errors are not swallowed. */
export class ValkeyWindowLimiter implements RateLimiter {
  constructor(
    private readonly opts: {
      counter: WindowCounter;
      prefix: string;
      limit: number;
      windowMs: number;
      now?: () => number;
    },
  ) {}

  async hit(key: string): Promise<LimitResult> {
    const now = this.opts.now ? this.opts.now() : Date.now();
    const bucket = Math.floor(now / this.opts.windowMs);
    const count = await this.opts.counter.incr(`${this.opts.prefix}:${key}:${bucket}`, this.opts.windowMs);
    if (count <= this.opts.limit) return { allowed: true };
    const resetAt = (bucket + 1) * this.opts.windowMs;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
  }
}

/** Connects to Valkey at `url`. Every process given the same URL and prefix shares the counters. */
export function createValkeyRateLimiter(opts: {
  url: string;
  prefix: string;
  limit?: number;
  windowMs?: number;
}): { limiter: ValkeyWindowLimiter; close: () => Promise<void> } {
  const redis = new Redis(opts.url, { maxRetriesPerRequest: 2 });
  const limiter = new ValkeyWindowLimiter({
    counter: valkeyWindowCounter(redis),
    prefix: opts.prefix,
    limit: opts.limit ?? CALLS_PER_MINUTE,
    windowMs: opts.windowMs ?? 60_000,
  });
  return { limiter, close: async () => void (await redis.quit()) };
}
