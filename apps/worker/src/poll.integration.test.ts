import { count, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, issues, runMigrations, seedReferenceData, type Db } from "@forkfirst/db";
import { createGitHubClient } from "@forkfirst/github";
import { RequestPacer } from "./pacer.js";
import type { JobContext } from "./context.js";
import { loadAliases, pollOnce } from "./poll.js";

/**
 * Runs one poll against the live GitHub search API. Needs GITHUB_TOKEN and DATABASE_URL in the environment.
 * The database must be disposable: the test deletes issues, repos and poll state before it runs.
 */
const token = process.env.GITHUB_TOKEN;
const databaseUrl = process.env.DATABASE_URL;
const skipReason = !token ? "GITHUB_TOKEN is not set" : !databaseUrl ? "DATABASE_URL is not set" : "";

describe.skipIf(skipReason !== "")(`live poll${skipReason ? ` (skipped: ${skipReason})` : ""}`, () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    await seedReferenceData(db);
    await db.execute(sql`TRUNCATE alerts_sent, issues, repos, poll_state, labels RESTART IDENTITY CASCADE`);
  });

  afterAll(async () => {
    await close?.();
  });

  it("stores at least one issue from a live poll of one label", async () => {
    const ctx: JobContext = {
      github: createGitHubClient(token),
      db,
      pacer: new RequestPacer(2_500),
      log: { debug() {}, info() {}, warn() {}, error: (m, meta) => console.error(m, meta) },
      now: () => new Date(),
    };
    const aliases = await loadAliases(ctx);
    const summary = await pollOnce(ctx, ["good first issue"], aliases);
    expect(summary.rateLimited).toBe(false);

    const [row] = await db.select({ n: count() }).from(issues);
    expect(Number(row?.n ?? 0)).toBeGreaterThan(0);
  }, 180_000);
});
