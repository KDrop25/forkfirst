import { type McpHttpDeps, mcpUrls, type OAuthDeps, SlidingWindowLimiter } from "@forkfirst/mcp";
import { appDb } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { skillCatalogue, skillKeys, skillKeysConfigured } from "@/lib/skills";

interface Limiters {
  mcpCalls: SlidingWindowLimiter;
  registrations: SlidingWindowLimiter;
}

// Kept on globalThis so dev hot reload does not reset the per-user limits.
const g = globalThis as unknown as { __forkfirstMcp?: Limiters };

function limiters(): Limiters {
  g.__forkfirstMcp ??= {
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

export function registrationLimiter(): SlidingWindowLimiter {
  return limiters().registrations;
}

export function mcpUrlsFromEnv() {
  return mcpUrls(siteUrl());
}
