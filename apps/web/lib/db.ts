import { type Transports, transportsFromEnv } from "@forkfirst/alerts";
import { createDb, type Db } from "@forkfirst/db";

interface Singletons {
  db: Db;
  transports: Transports;
}

// One pool and one transport set per server process, kept on globalThis so dev hot reload does not leak pools.
const g = globalThis as unknown as { __forkfirst?: Singletons };

export function appDb(): Db {
  return singletons().db;
}

export function appTransports(): Transports {
  return singletons().transports;
}

function singletons(): Singletons {
  if (!g.__forkfirst) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is required");
    const { db } = createDb(url);
    g.__forkfirst = { db, transports: transportsFromEnv() };
  }
  return g.__forkfirst;
}
