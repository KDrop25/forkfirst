import { createDb, type Db, issues, repos, runMigrations } from "@forkfirst/db";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backfillRequiredSkills } from "./backfill.js";

// Needs DATABASE_URL pointing at a disposable, migrated Postgres 16.
const databaseUrl = process.env.DATABASE_URL;
const tag = `bf${Date.now()}`;

describe.skipIf(!databaseUrl)("required skills backfill against Postgres", () => {
  let db: Db;
  let close: () => Promise<void>;
  const repoIds: number[] = [];
  const issueIds: number[] = [];

  beforeAll(async () => {
    const created = createDb(databaseUrl as string);
    db = created.db;
    close = () => created.pool.end();
    await runMigrations(db);
    const [repo] = await db
      .insert(repos)
      .values({
        githubId: BigInt(Date.now()),
        fullName: `acme/${tag}`,
        owner: "acme",
        name: tag,
        primaryLanguage: "TypeScript",
        languages: ["TypeScript"],
        frameworkHints: ["react"],
        stars: 10,
        eligible: true,
      })
      .returning({ id: repos.id });
    const [plain] = await db
      .insert(repos)
      .values({
        githubId: BigInt(Date.now() + 1),
        fullName: `acme/${tag}-plain`,
        owner: "acme",
        name: `${tag}-plain`,
        primaryLanguage: null,
        languages: [],
        frameworkHints: [],
        stars: 1,
        eligible: true,
      })
      .returning({ id: repos.id });
    if (!repo || !plain) throw new Error("repo not created");
    repoIds.push(repo.id, plain.id);
    const base = { kinds: ["docs"], bodyExcerpt: "", bodyLength: 0, updatedAt: new Date(), score: 50 };
    const rows = await db
      .insert(issues)
      .values([
        {
          ...base,
          githubId: BigInt(Date.now() * 10 + 1),
          nodeId: `${tag}-1`,
          repoId: repo.id,
          number: 1,
          url: `https://github.com/acme/${tag}/issues/1`,
          title: "Fix docs",
        },
        {
          ...base,
          githubId: BigInt(Date.now() * 10 + 2),
          nodeId: `${tag}-2`,
          repoId: plain.id,
          number: 2,
          url: `https://github.com/acme/${tag}-plain/issues/2`,
          title: "Plain",
        },
      ])
      .returning({ id: issues.id });
    for (const r of rows) issueIds.push(r.id);
  });

  afterAll(async () => {
    if (issueIds.length) await db.delete(issues).where(inArray(issues.id, issueIds));
    if (repoIds.length) await db.delete(repos).where(inArray(repos.id, repoIds));
    await close();
  });

  it("fills required skills for an issue whose repo has a known language, and leaves the rest empty", async () => {
    const result = await backfillRequiredSkills(db, { batchSize: 1 });
    expect(result.scanned).toBeGreaterThanOrEqual(2);
    const [withSkills] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, issueIds[0] as number));
    expect(withSkills?.requiredSkills).toEqual(expect.arrayContaining(["typescript", "react", "docs"]));
    const [plain] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, issueIds[1] as number));
    expect(plain?.requiredSkills).toEqual(["docs"]);
  });

  it("is safe to run again: filled issues are not selected", async () => {
    const again = await backfillRequiredSkills(db, { batchSize: 1 });
    expect(again.updated).toBe(0);
  });
});
