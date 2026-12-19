import { describe, expect, it } from "vitest";
import { CALLS_PER_MINUTE, SlidingWindowLimiter } from "./ratelimit.js";

describe("SlidingWindowLimiter", () => {
  it("allows 60 calls a minute per user and then refuses with a wait time", () => {
    const t = 1_000_000;
    const limiter = new SlidingWindowLimiter({ limit: CALLS_PER_MINUTE, windowMs: 60_000, now: () => t });
    for (let i = 0; i < 60; i++) expect(limiter.hit("u1").allowed).toBe(true);
    const refused = limiter.hit("u1");
    expect(refused.allowed).toBe(false);
    if (!refused.allowed) expect(refused.retryAfterSeconds).toBe(60);
    expect(limiter.hit("u2").allowed).toBe(true);
  });

  it("frees a slot once the oldest call leaves the window", () => {
    let t = 0;
    const limiter = new SlidingWindowLimiter({ limit: 2, windowMs: 1000, now: () => t });
    expect(limiter.hit("k").allowed).toBe(true);
    t = 500;
    expect(limiter.hit("k").allowed).toBe(true);
    expect(limiter.hit("k").allowed).toBe(false);
    t = 1001;
    expect(limiter.hit("k").allowed).toBe(true);
  });
});
