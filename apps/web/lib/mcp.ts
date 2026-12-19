import {
  createValkeyRateLimiter,
  type McpHttpDeps,
  mcpUrls,
  type OAuthDeps,
  type RateLimiter,
  SlidingWindowLimiter,
} from "@forkfirst/mcp";
import { appDb } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { skillCatalogue, skillKeys, skillKeysConfigured } from "@/lib/skills";

interface Limiters {
  mcpCalls: RateLimiter;
  registrations: RateLimiter;
}

// Kept on globalThis so dev hot reload does not reset the per-user limits.
const g = globalThis as unknown as { __forkfirstMcp?: Limiters };

/**
 * With VALKEY_URL set, both limiters count in Valkey, so every web process shares the limits. Without it (local
 * development and tests) they count in memory for this process only.
 */
function limiters(): Limiters {
  const url = process.env.VALKEY_URL;
  g.__forkfirstMcp ??= url
    ? {
        mcpCalls: createValkeyRateLimiter({ url, prefix: "mcp:calls" }).limiter,
        registrations: createValkeyRateLimiter({ url, prefix: "mcp:register", limit: 10 }).limiter,
      }
    : {
        mcpCalls: new SlidingWindowLimiter(),
        registrations: new SlidingWindowLimiter({ limit: 10, windowMs: 60_000 }),
      };
  return g.__forkfirstMcp;
}

export function mcpAvailable(): boolean {
  return skillKeysConfigured();
}

/** Dependencies for the /mcp endpoint. Needs SKILL_DATA_KEY, because suggestions and profiles are encrypted. */
export function mcpHttpDeps(): McpHttpDeps {
  return {
    db: appDb(),
    keys: skillKeys(),
    catalogue: skillCatalogue(),
    limiter: limiters().mcpCalls,
    urls: mcpUrls(siteUrl()),
  };
}

export function oauthDeps(): OAuthDeps {
  return {
    db: appDb(),
    urls: mcpUrls(siteUrl()),
    fetch: (url, init) => fetch(url, init),
  };
}

export function registrationLimiter(): RateLimiter {
  return limiters().registrations;
}

export function mcpUrlsFromEnv() {
  return mcpUrls(siteUrl());
}
