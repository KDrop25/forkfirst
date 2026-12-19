import { gzipSync } from "node:zlib";
import {
  createDb,
  type Db,
  labelAliases,
  labelAliasProposals,
  runMigrations,
  seedReferenceData,
} from "@forkfirst/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { JobContext } from "../context.js";
import { RequestPacer } from "../pacer.js";
import { hourlyArchiveUrls } from "./gharchive.js";
import { gharchiveOnce, PROPOSAL_MIN_COUNT } from "./job.js";

/** Needs DATABASE_URL pointing at a disposable Postgres 16. The test truncates the alias tables. */
const databaseUrl = process.env.DATABASE_URL;

const NOW = new Date("2026-12-19T10:30:00Z");
const labeled = (name: string) =>
  JSON.stringify({
    type: "IssuesEvent",
    payload: { action: "labeled", label: { name }, issue: { number: 1 } },
  });

describe.skipIf(!databaseUrl)("gharchive job (database)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    // Start from the seed alias set. A shared database can hold aliases an admin accepted in an earlier run,
    // and those would hide the proposals this test expects.
    await db.execute(sql`TRUNCATE label_alias_proposals, label_aliases RESTART IDENTITY CASCADE`);
    await seedReferenceData(db);
  });

  afterAll(async () => {
    await close?.();
  });

  it("proposes frequent unknown labels, skips known aliases, and never enables anything", async () => {
    const hours = hourlyArchiveUrls(NOW, 7);
    const first = hours[0] as string;
    // One hour of data: frequent labels, a known alias, a rare label, and one event with a missing field.
    const lines = [
      ...Array.from({ length: PROPOSAL_MIN_COUNT }, () => labeled("needs-help")),
      ...Array.from({ length: PROPOSAL_MIN_COUNT + 5 }, () => labeled("Area Docs")),
      ...Array.from({ length: 3 }, () => labeled("rare-thing")),
      ...Array.from({ length: PROPOSAL_MIN_COUNT }, () => labeled("good first issue")),
      JSON.stringify({ type: "IssuesEvent", payload: { action: "labeled", label: {} } }),
    ];
    const body = gzipSync(lines.join("\n"));
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === first) return new Response(body, { status: 200 });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;

    const warnings: string[] = [];
    const ctx: JobContext = {
      github: {} as JobContext["github"],
      db,
      pacer: new RequestPacer(0),
      log: {
        debug() {},
        info() {},
        warn: (msg: string) => warnings.push(msg),
        error() {},
      },
      now: () => NOW,
    };

    const summary = await gharchiveOnce(ctx, { days: 7, fetchImpl });
    expect(summary.hoursRead).toBe(1);
    expect(summary.hoursMissing).toBe(hours.length - 1);
    expect(summary.hoursFailed).toBe(0);
    expect(warnings).toContain("gharchive payload field missing");

    const rows = await db.select().from(labelAliasProposals);
    const byLabel = new Map(rows.map((r) => [r.label, r]));
    expect(byLabel.get("needs-help")?.suggestedKind).toBe("help-wanted");
    expect(byLabel.get("needs-help")?.status).toBe("pending");
    expect(byLabel.get("area-docs")?.suggestedKind).toBe("docs");
    expect(byLabel.has("good-first-issue")).toBe(false);
    expect(byLabel.has("rare-thing")).toBe(false);

    const aliases = await db.select().from(labelAliases);
    expect(aliases.some((a) => a.alias === "needs-help")).toBe(false);
    expect(aliases.some((a) => a.alias === "area-docs")).toBe(false);
  });
});
