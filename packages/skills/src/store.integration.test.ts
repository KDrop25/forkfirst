import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createDb,
  type Db,
  issues,
  quizAttempts,
  repos,
  runMigrations,
  seedReferenceData,
  users,
} from "@forkfirst/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { canStartAttempt } from "./quiz.js";
import { analyseResume } from "./resume-flow.js";
import { type SealKeys, sealKeysFrom } from "./seal.js";
import {
  cacheGithubHistory,
  confirmSkill,
  deleteAccount,
  exportAccount,
  lastQuizStart,
  loadProfile,
  readGithubHistoryCache,
  removeSkill,
  saveSkills,
  suggestIssuesForUser,
  syncCatalogue,
} from "./store.js";

/** Needs DATABASE_URL pointing at a disposable Postgres 16. The test truncates the skill and user tables. */
const databaseUrl = process.env.DATABASE_URL;
const keys: SealKeys = sealKeysFrom(Buffer.alloc(32, 7).toString("base64"));
const catalogue = loadCatalogue();
const fixtures = join(__dirname, "..", "fixtures");
const MARKER = "Zorblax Quillfeather";

describe.skipIf(!databaseUrl)("skill profiles (database)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    await seedReferenceData(db);
    await db.execute(sql`TRUNCATE users, repos, skills, quiz_questions RESTART IDENTITY CASCADE`);
    await syncCatalogue(db, catalogue);
  });

  afterAll(async () => {
    await close?.();
  });

  async function user(id: string) {
    await db.insert(users).values({ id, email: `${id}@example.test`, name: id });
    return id;
  }

  it("syncs the catalogue and is safe to run twice", async () => {
    await syncCatalogue(db, catalogue);
    const rows = await db.execute(sql`select count(*)::int as n from skills`);
    expect((rows.rows[0] as { n: number }).n).toBe(catalogue.skills.length);
    const qs = await db.execute(sql`select count(*)::int as n from quiz_questions`);
    expect((qs.rows[0] as { n: number }).n).toBe(catalogue.questions.length);
  });

  it("stores skills encrypted: no slug or level appears in the raw row", async () => {
    const uid = await user("u-enc");
    await saveSkills(db, keys, uid, [{ slug: "typescript", level: 3, source: "form", confirmed: true }]);
    const [raw] = (await db.execute(sql`select * from user_skills where user_id = ${uid}`)).rows as Array<
      Record<string, unknown>
    >;
    const text = JSON.stringify(raw);
    expect(text).not.toContain("typescript");
    expect(raw?.skill_hash).not.toBe("typescript");
    const profile = await loadProfile(db, keys, uid);
    expect(profile).toEqual([expect.objectContaining({ slug: "typescript", level: 3, source: "form" })]);
  });

  it("keeps one row per skill and updates it in place", async () => {
    const uid = await user("u-upsert");
    await saveSkills(db, keys, uid, [{ slug: "go", level: 1, source: "form", confirmed: true }]);
    await saveSkills(db, keys, uid, [{ slug: "go", level: 4, source: "quiz", confirmed: true }]);
    const profile = await loadProfile(db, keys, uid);
    expect(profile).toHaveLength(1);
    expect(profile[0]).toMatchObject({ slug: "go", level: 4, source: "quiz" });
  });

  it("keeps GitHub suggestions unconfirmed until the user confirms them", async () => {
    const uid = await user("u-confirm");
    await saveSkills(db, keys, uid, [{ slug: "rust", level: 2, source: "github", confirmed: false }]);
    expect((await loadProfile(db, keys, uid))[0]?.confirmedAt).toBeNull();
    await confirmSkill(db, keys, uid, "rust");
    expect((await loadProfile(db, keys, uid))[0]?.confirmedAt).not.toBeNull();
    await removeSkill(db, keys, uid, "rust");
    expect(await loadProfile(db, keys, uid)).toEqual([]);
  });

  it("ranks issues only from confirmed skills and leaves out opted-out repos", async () => {
    const uid = await user("u-match");
    await saveSkills(db, keys, uid, [
      { slug: "typescript", level: 3, source: "form", confirmed: true },
      { slug: "docker", level: 1, source: "github", confirmed: false },
    ]);
    const [repo] = await db
      .insert(repos)
      .values({
        githubId: BigInt(9001),
        fullName: "acme/match",
        owner: "acme",
        name: "match",
        eligible: true,
      })
      .returning({ id: repos.id });
    const [optedOut] = await db
      .insert(repos)
      .values({
        githubId: BigInt(9002),
        fullName: "acme/private-one",
        owner: "acme",
        name: "private-one",
        eligible: true,
        optedOut: true,
      })
      .returning({ id: repos.id });
    const base = { nodeId: "n", updatedAt: new Date(), url: "https://github.example.test/x", bodyLength: 0 };
    await db.insert(issues).values([
      {
        ...base,
        githubId: BigInt(81),
        repoId: repo?.id as number,
        number: 1,
        title: "fits",
        difficulty: 2,
        requiredSkills: ["typescript"],
      },
      {
        ...base,
        githubId: BigInt(82),
        repoId: repo?.id as number,
        number: 2,
        title: "stretch",
        difficulty: 4,
        requiredSkills: ["typescript"],
      },
      {
        ...base,
        githubId: BigInt(83),
        repoId: repo?.id as number,
        number: 3,
        title: "docker only",
        difficulty: 1,
        requiredSkills: ["docker"],
      },
      {
        ...base,
        githubId: BigInt(84),
        repoId: optedOut?.id as number,
        number: 4,
        title: "hidden",
        difficulty: 1,
        requiredSkills: ["typescript"],
      },
      {
        ...base,
        githubId: BigInt(85),
        repoId: repo?.id as number,
        number: 5,
        title: "closed",
        difficulty: 1,
        requiredSkills: ["typescript"],
        active: false,
      },
    ]);
    const matches = await suggestIssuesForUser(db, keys, uid, { catalogue: catalogue.skills });
    expect(matches.map((m) => m.issue.title)).toEqual(["fits", "stretch"]);
    expect(matches[1]?.stretch).toBe(true);
    expect(matches[0]?.why).toBe("Matches TypeScript 3");
  });

  it("records quiz starts and blocks a second start on the same day", async () => {
    const uid = await user("u-quiz");
    const now = new Date();
    expect(await lastQuizStart(db, uid, "git")).toBeNull();
    await db.insert(quizAttempts).values({ userId: uid, skill: "git", questionIds: ["git-001"], total: 1 });
    const last = await lastQuizStart(db, uid, "git");
    expect(canStartAttempt(last, now)).toBe(false);
  });

  it("caches the GitHub mapping for 7 days, sealed, and expires it", async () => {
    const uid = await user("u-cache");
    const fetchedAt = new Date("2026-12-19T00:00:00Z");
    await cacheGithubHistory(db, keys, uid, {
      suggestions: [{ slug: "typescript", level: 2, ownRepos: 2, mergedPullRequests: 0 }],
      truncated: false,
      fetchedAt,
    });
    const fresh = await readGithubHistoryCache(db, keys, uid, new Date("2026-12-25T00:00:00Z"));
    expect(fresh?.suggestions[0]).toMatchObject({ slug: "typescript", level: 2 });
    expect(await readGithubHistoryCache(db, keys, uid, new Date("2026-12-27T00:00:00Z"))).toBeNull();
    const raw = JSON.stringify(
      (await db.execute(sql`select * from github_skill_cache where user_id = ${uid}`)).rows,
    );
    expect(raw).not.toContain("typescript");
  });

  it("exports the account as JSON and deletes everything derived from it", async () => {
    const uid = await user("u-gone");
    const other = await user("u-stays");
    await saveSkills(db, keys, uid, [{ slug: "python", level: 2, source: "form", confirmed: true }]);
    await saveSkills(db, keys, other, [{ slug: "python", level: 4, source: "form", confirmed: true }]);
    await db.insert(quizAttempts).values({ userId: uid, skill: "python", questionIds: ["py-001"], total: 1 });
    await cacheGithubHistory(db, keys, uid, { suggestions: [], truncated: false, fetchedAt: new Date() });
    const exported = await exportAccount(db, keys, uid);
    expect(exported.skills).toEqual([expect.objectContaining({ skill: "python", level: 2 })]);
    expect(JSON.stringify(exported)).not.toContain("u-stays");

    await deleteAccount(db, uid);
    const left = await db.execute(sql`
      select
        (select count(*)::int from users where id = ${uid}) as users,
        (select count(*)::int from user_skills where user_id = ${uid}) as skills,
        (select count(*)::int from quiz_attempts where user_id = ${uid}) as attempts,
        (select count(*)::int from github_skill_cache where user_id = ${uid}) as cache`);
    expect(left.rows[0]).toEqual({ users: 0, skills: 0, attempts: 0, cache: 0 });
    expect(await loadProfile(db, keys, other)).toHaveLength(1);
  });

  it("proves a resume leaves no file or text behind: nothing in the DB, the output or the logs", async () => {
    const uid = await user("u-resume");
    const bytes = new Uint8Array(readFileSync(join(fixtures, "made-up-resume-marker.pdf")));
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
    );
    let analysis: Awaited<ReturnType<typeof analyseResume>>;
    try {
      analysis = await analyseResume(bytes, catalogue.skills, {
        enabled: false,
        baseUrl: "http://127.0.0.1:8080",
        timeoutMs: 1000,
      });
      // The confirm step: only the skills the user keeps are saved.
      await saveSkills(
        db,
        keys,
        uid,
        analysis.candidates
          .filter((c) => c.slug === "typescript")
          .map((c) => ({ slug: c.slug, level: c.level, source: "resume" as const, confirmed: true })),
      );
    } finally {
      for (const s of spies) s.mockRestore();
    }
    expect(analysis.candidates.map((c) => c.slug)).toContain("typescript");
    expect(JSON.stringify(analysis)).not.toContain(MARKER);
    expect(bytes.every((b) => b === 0)).toBe(true);
    expect(logs.join("\n")).not.toContain(MARKER);

    // Dump every table in the public schema as text and search it.
    const tables = await db.execute(sql`
      select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
    for (const row of tables.rows as Array<{ table_name: string }>) {
      const name = row.table_name.replace(/"/g, '""');
      const dump = await db.execute(sql.raw(`select row_to_json(t)::text as line from "${name}" t`));
      const text = (dump.rows as Array<{ line: string }>).map((r) => r.line).join("\n");
      expect(text, `table ${row.table_name}`).not.toContain(MARKER);
      expect(text, `table ${row.table_name}`).not.toContain("Quillfeather");
    }
  });
});
