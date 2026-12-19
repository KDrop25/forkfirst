import { Redis } from "ioredis";
import { afterAll, describe, expect, it } from "vitest";
import { createValkeyRateLimiter } from "./ratelimit.js";

// Runs against a disposable Valkey (VALKEY_URL). Two independent clients stand in for two processes.
const VALKEY_URL = process.env.VALKEY_URL;
const tag = `rl${Date.now()}`;
const probes: Redis[] = [];

describe.skipIf(!VALKEY_URL)("Valkey rate limiter across processes", () => {
  afterAll(async () => {
    const cleanup = new Redis(VALKEY_URL as string);
    const keys = await cleanup.keys(`${tag}*`);
    if (keys.length) await cleanup.del(...keys);
    await cleanup.quit();
    for (const p of probes) await p.quit();
  });

  it("shares one limit between two processes", async () => {
    const a = createValkeyRateLimiter({
      url: VALKEY_URL as string,
      prefix: `${tag}-shared`,
      limit: 3,
      windowMs: 60_000,
    });
    const b = createValkeyRateLimiter({
      url: VALKEY_URL as string,
      prefix: `${tag}-shared`,
      limit: 3,
      windowMs: 60_000,
    });
    try {
      expect((await a.limiter.hit("u1")).allowed).toBe(true);
      expect((await b.limiter.hit("u1")).allowed).toBe(true);
      expect((await a.limiter.hit("u1")).allowed).toBe(true);
      const refused = await b.limiter.hit("u1");
      expect(refused.allowed).toBe(false);
      if (!refused.allowed) expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      // Another user has their own counter.
      expect((await b.limiter.hit("u2")).allowed).toBe(true);
    } finally {
      await a.close();
      await b.close();
    }
  });

  it("opens a new window once the old one has passed", async () => {
    const a = createValkeyRateLimiter({
      url: VALKEY_URL as string,
      prefix: `${tag}-window`,
      limit: 1,
      windowMs: 500,
    });
    try {
      expect((await a.limiter.hit("k")).allowed).toBe(true);
      expect((await a.limiter.hit("k")).allowed).toBe(false);
      await new Promise((r) => setTimeout(r, 600));
      expect((await a.limiter.hit("k")).allowed).toBe(true);
    } finally {
      await a.close();
    }
  });

  it("gives every counter key a time to live, so none is kept forever", async () => {
    const a = createValkeyRateLimiter({
      url: VALKEY_URL as string,
      prefix: `${tag}-ttl`,
      limit: 5,
      windowMs: 60_000,
    });
    const probe = new Redis(VALKEY_URL as string);
    probes.push(probe);
    try {
      await a.limiter.hit("ttl-user");
      const keys = await probe.keys(`${tag}-ttl:*`);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect(await probe.pttl(key)).toBeGreaterThan(0);
    } finally {
      await a.close();
    }
  });
});
