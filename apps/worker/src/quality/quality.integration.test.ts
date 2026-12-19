import { createDb, type Db, repos, runMigrations, seedReferenceData } from "@forkfirst/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { JobContext } from "../context.js";
import { RequestPacer } from "../pacer.js";
import { qualityOnce } from "./job.js";

/** Needs DATABASE_URL pointing at a disposable Postgres 16. The test truncates the repos table. */
const databaseUrl = process.env.DATABASE_URL;
const NOW = new Date("2026-12-19T12:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;

describe.skipIf(!databaseUrl)("quality job (database)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    await seedReferenceData(db);
    await db.execute(sql`TRUNCATE repos, issues, alerts_sent RESTART IDENTITY CASCADE`);
  });

  afterAll(async () => {
    await close?.();
  });

  it("scores eligible repos from one batched GraphQL response and skips opted-out and ineligible ones", async () => {
    const base = { githubId: 0n, owner: "acme", name: "", fullName: "", eligible: true };
    await db.insert(repos).values([
      { ...base, githubId: 1n, name: "good", fullName: "acme/good" },
      { ...base, githubId: 2n, name: "gone", fullName: "acme/gone" },
      { ...base, githubId: 3n, name: "out", fullName: "acme/out", optedOut: true },
      { ...base, githubId: 4n, name: "fork", fullName: "acme/fork", eligible: false },
    ]);

    const graphql = async (_query: string, variables: Record<string, string>) => {
      // Two repos requested, in order: acme/good (r0) and acme/gone (r1, missing from GitHub).
      expect(variables).toEqual({ o0: "acme", n0: "good", o1: "acme", n1: "gone" });
      return {
        rateLimit: { remaining: 4000, resetAt: NOW.toISOString(), cost: 1 },
        r0: {
          latestRelease: { publishedAt: new Date(NOW.getTime() - 10 * DAY).toISOString() },
          issues: {
            nodes: [
              {
                createdAt: new Date(NOW.getTime() - DAY).toISOString(),
                comments: {
                  nodes: [
                    {
                      createdAt: new Date(NOW.getTime() - DAY + 3 * HOUR).toISOString(),
                      authorAssociation: "MEMBER",
                    },
                  ],
                },
              },
            ],
          },
          pullRequests: {
            nodes: [
              { mergedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), authorAssociation: "FIRST_TIMER" },
            ],
          },
        },
        r1: null,
      };
    };

    const ctx: JobContext = {
      github: { graphql } as unknown as JobContext["github"],
      db,
      pacer: new RequestPacer(0),
      log: { debug() {}, info() {}, warn() {}, error() {} },
      now: () => NOW,
    };

    const summary = await qualityOnce(ctx);
    expect(summary).toEqual({ selected: 2, scored: 1, missing: 1, rateLimited: false });

    const [good] = await db.select().from(repos).where(eq(repos.fullName, "acme/good"));
    expect(good?.medianFirstReplyHours).toBe(3);
    expect(good?.firstTimerMergedShare).toBe(1);
    expect(good?.qualityScore).toBe(100);
    expect(good?.qualityComputedAt?.getTime()).toBe(NOW.getTime());

    const [gone] = await db.select().from(repos).where(eq(repos.fullName, "acme/gone"));
    expect(gone?.qualityScore).toBeNull();
    expect(gone?.qualityComputedAt).not.toBeNull();

    // Opted-out and ineligible repos are never selected.
    const again = await qualityOnce(ctx);
    expect(again.selected).toBe(0);
  });
});
