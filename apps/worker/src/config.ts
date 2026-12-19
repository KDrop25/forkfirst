import type { ConnectionOptions } from "bullmq";

export interface Config {
  databaseUrl: string;
  valkeyUrl: string;
  githubToken: string | undefined;
  pollLabels: string[];
  searchRequestsPerMinute: number;
  logLevel: "debug" | "info" | "warn" | "error";
  /** Public site URL, used in alert links. Optional: alerts are skipped without it. */
  siteUrl: string;
  /** HMAC secret for signed unsubscribe and pause links (at least 16 characters). */
  alertLinkSecret: string | undefined;
}

export const DEFAULT_POLL_LABELS = [
  "good first issue",
  "good-first-issue",
  "help wanted",
  "first-timers-only",
  "beginner",
  "easy",
  "up-for-grabs",
  "documentation",
  "hacktoberfest",
];

const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const perMinute = Number(env.SEARCH_REQUESTS_PER_MINUTE ?? 24);
  if (!Number.isFinite(perMinute) || perMinute <= 0 || perMinute > 25) {
    throw new Error("SEARCH_REQUESTS_PER_MINUTE must be between 1 and 25");
  }
  const labels = env.POLL_LABELS
    ? env.POLL_LABELS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : DEFAULT_POLL_LABELS;
  const level = (env.LOG_LEVEL ?? "info") as Config["logLevel"];
  return {
    databaseUrl,
    valkeyUrl: env.VALKEY_URL ?? "redis://localhost:6379",
    githubToken: env.GITHUB_TOKEN || undefined,
    pollLabels: labels,
    searchRequestsPerMinute: perMinute,
    logLevel: LOG_LEVELS.includes(level) ? level : "info",
    siteUrl: env.SITE_URL ?? "http://localhost:3000",
    alertLinkSecret: env.ALERT_LINK_SECRET || undefined,
  };
}

/** Parses redis://[user:pass@]host[:port][/db] into BullMQ connection options. */
export function connectionFromUrl(url: string): ConnectionOptions {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : undefined,
    maxRetriesPerRequest: null,
  };
}
