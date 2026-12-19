import type { Db } from "@forkfirst/db";
import type { GitHubClient } from "@forkfirst/github";
import type { RequestPacer } from "./pacer.js";

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

/** Everything a job needs. Passed in so tests can supply a fake GitHub client and a fixed clock. */
export interface JobContext {
  github: GitHubClient;
  db: Db;
  pacer: RequestPacer;
  log: Logger;
  now: () => Date;
}

export function consoleLogger(level: "debug" | "info" | "warn" | "error"): Logger {
  const order = ["debug", "info", "warn", "error"];
  const min = order.indexOf(level);
  const emit = (lvl: string, msg: string, meta?: Record<string, unknown>) => {
    if (order.indexOf(lvl) < min) return;
    const line = JSON.stringify({ time: new Date().toISOString(), level: lvl, msg, ...meta });
    (lvl === "error" ? console.error : console.log)(line);
  };
  return {
    debug: (m, meta) => emit("debug", m, meta),
    info: (m, meta) => emit("info", m, meta),
    warn: (m, meta) => emit("warn", m, meta),
    error: (m, meta) => emit("error", m, meta),
  };
}
