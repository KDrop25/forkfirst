import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runMatchJob } from "@forkfirst/alerts";
import {
  alertChannels,
  alertsSent,
  createDb,
  type Db,
  issues,
  repos,
  runMigrations,
  savedFilters,
  seedReferenceData,
  users,
} from "@forkfirst/db";
import type { GitHubClient } from "@forkfirst/github";
import { type ParsedEvent, parseWebhook } from "@forkfirst/github-app";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { JobContext } from "./context.js";
import { deriveIssueFields } from "./derive.js";
import { applyGitHubEvent } from "./github-events.js";
import { labelsToKinds } from "./normalize.js";
import { RequestPacer } from "./pacer.js";
import { loadAliases } from "./poll.js";

/** Needs DATABASE_URL pointing at a disposable, migrated Postgres 16. Uses repo github id 1001 only. */
const databaseUrl = process.env.DATABASE_URL;
const FIXTURES = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "packages",
  "github-app",
  "fixtures",
);
const sample = (event: string, file: string): ParsedEvent => {
  const parsed = parseWebhook(event, JSON.parse(readFileSync(resolve(FIXTURES, file), "utf8")));
  if (!parsed) throw new Error(`fixture ${file} did not parse`);
  return parsed;
};
const ISSUE_ID = 900042;
const REPO_GITHUB_ID = 1001;
const USER_ID = "p4-maintainer-test-user";

describe.skipIf(!databaseUrl)("GitHub events against Postgres", () => {
  let db: Db;
  let close: () => Promise<void>;
  let ctx: JobContext;
  let aliases: Map<string, string>;
  let outDir: string;

  const issueRow = async () => {
    const [row] = await db
      .select()
      .from(issues)
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));
    if (!row) throw new Error("issue missing");
    return row;
  };

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    await seedReferenceData(db);
    // Clean only what this file creates.
    const old = await db
      .select({ id: repos.id })
      .from(repos)
      .where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    const oldIds = old.map((r) => r.id);
    if (oldIds.length) {
      // Alerts reference issues, so they go first. A run that stopped early can leave them behind.
      await db
        .delete(alertsSent)
        .where(sql`issue_id in (select id from issues where ${inArray(issues.repoId, oldIds)})`);
      await db.delete(issues).where(inArray(issues.repoId, oldIds));
      await db.delete(repos).where(inArray(repos.id, oldIds));
    }
    await db.delete(users).where(eq(users.id, USER_ID));
    const now = new Date();
    await db.insert(repos).values({
      githubId: BigInt(REPO_GITHUB_ID),
      fullName: "acme/widgets",
      owner: "acme",
      name: "widgets",
      primaryLanguage: "TypeScript",
      languages: ["TypeScript"],
      license: "MIT",
      stars: 1200,
      eligible: true,
      enrichedAt: now,
    });
    ctx = {
      github: {} as unknown as GitHubClient,
      db,
      pacer: new RequestPacer(1),
      log: { debug() {}, info() {}, warn() {}, error() {} },
      now: () => new Date(),
    };
    aliases = await loadAliases(ctx);
    outDir = mkdtempSync(path.join(tmpdir(), "ff-events-"));
  });

  afterAll(async () => {
    await db.delete(alertsSent).where(sql`issue_id in (select id from issues where github_id = ${ISSUE_ID})`);
    await db.delete(savedFilters).where(eq(savedFilters.userId, USER_ID));
    await db.delete(alertChannels).where(eq(alertChannels.userId, USER_ID));
    await db.delete(users).where(eq(users.id, USER_ID));
    await db.delete(issues).where(eq(issues.githubId, BigInt(ISSUE_ID)));
    await db
      .delete(alertsSent)
      .where(
        sql`issue_id in (select id from issues where repo_id in (select id from repos where github_id = ${REPO_GITHUB_ID}))`,
      );
    await db.delete(issues).where(sql`repo_id in (select id from repos where github_id = ${REPO_GITHUB_ID})`);
    await db.delete(repos).where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    if (outDir) rmSync(outDir, { recursive: true, force: true });
    await close?.();
  });

  it("stores an opened issue, records the installation and keeps it active", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("issues", "issues-opened.json"))).toBe("stored");
    const row = await issueRow();
    expect(row.active).toBe(true);
    expect(row.labels).toEqual(["good first issue", "documentation"]);
    const [repo] = await db
      .select()
      .from(repos)
      .where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    expect(repo?.appInstallationId).toBe(5001);
  });

  it("applies a label added later without touching the maintainer's mentor flag", async () => {
    await db
      .update(issues)
      .set({ mentorAvailable: true })
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));
    expect(await applyGitHubEvent(ctx, aliases, sample("issues", "issues-labeled.json"))).toBe("stored");
    const row = await issueRow();
    expect(row.labels).toContain("help wanted");
    expect(row.mentorAvailable).toBe(true);
  });

  it("retires an issue as soon as it is assigned", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("issues", "issues-assigned.json"))).toBe("retired");
    const row = await issueRow();
    expect(row.active).toBe(false);
    expect(row.retiredReason).toBe("assigned");
    expect(row.hasAssignee).toBe(true);
  });

  it("ignores a late-arriving edit that is older than the stored issue", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("issues", "issues-stale-edit.json"))).toBe(
      "skipped-stale",
    );
    expect((await issueRow()).title).toBe("Document the retry options for the client");
  });

  it("retires a closed issue", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("issues", "issues-closed.json"))).toBe("retired");
    const row = await issueRow();
    expect(row.state).toBe("closed");
    expect(row.retiredReason).toBe("closed");
  });

  it("renames a label on every issue that carries it", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("label", "label-edited.json"))).toBe("relabelled");
    const row = await issueRow();
    expect(row.labels).toContain("kind-docs");
    expect(row.labels).not.toContain("documentation");
  });

  it("removes a deleted label", async () => {
    expect(await applyGitHubEvent(ctx, aliases, sample("label", "label-deleted.json"))).toBe("relabelled");
    expect((await issueRow()).labels).not.toContain("help wanted");
  });

  it("recomputes difficulty and required skills from the new labels when a label is deleted", async () => {
    // Start from a stale, deliberately wrong pair so a recompute is visible in the assertions.
    await db
      .update(issues)
      .set({
        labels: ["good first issue", "bug", "help wanted"],
        kinds: labelsToKinds(["good first issue", "bug", "help wanted"], aliases),
        difficulty: 4,
        requiredSkills: ["stale-skill"],
      })
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));

    const event: ParsedEvent = {
      kind: "label",
      action: "deleted",
      label: "bug",
      previousName: null,
      repoFullName: "acme/widgets",
      repoGithubId: REPO_GITHUB_ID,
      installationId: 5001,
    };
    expect(await applyGitHubEvent(ctx, aliases, event)).toBe("relabelled");

    const row = await issueRow();
    const [repo] = await db
      .select()
      .from(repos)
      .where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    if (!repo) throw new Error("repo missing");
    const remaining = ["good first issue", "help wanted"];
    expect(row.labels).toEqual(remaining);
    expect(row.kinds).toEqual(labelsToKinds(remaining, aliases));
    const expected = deriveIssueFields({
      kinds: labelsToKinds(remaining, aliases),
      title: row.title,
      body: row.bodyExcerpt,
      bodyLength: row.bodyLength,
      repo,
    });
    expect(row.difficulty).toBe(expected.difficulty);
    expect(row.requiredSkills).toEqual(expected.requiredSkills);
    expect(row.requiredSkills).not.toEqual(["stale-skill"]);
  });

  it("does not run alerts for a repo whose maintainer paused them, and runs them again after unpausing", async () => {
    await db
      .insert(users)
      .values({ id: USER_ID, email: "p4-maintainer@example.test", emailVerified: new Date() });
    await db.insert(savedFilters).values({
      userId: USER_ID,
      name: "p4 test filter",
      criteria: { languages: [], frameworks: [], kinds: [], difficulties: [], minStars: 0, minScore: 0 },
      channels: ["email"],
      active: true,
    });
    await db.insert(alertChannels).values({
      userId: USER_ID,
      kind: "email",
      address: "p4-maintainer@example.test",
      confirmedAt: new Date(),
    });
    // The planner only alerts for issues created after the filter was saved, so the issue is made newer here.
    await db
      .update(issues)
      .set({ createdAt: new Date() })
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));
    const transports = {
      email: { send: async () => ({ ok: true as const, id: "fake" }) },
      telegram: null,
      push: null,
    } as unknown as Parameters<typeof runMatchJob>[0]["transports"];
    const issueIds = async () => (await issueRow()).id;
    const alertsFor = async (id: number) =>
      (await db.select().from(alertsSent).where(eq(alertsSent.issueId, id))).filter(
        (r) => r.userId === USER_ID,
      );

    await db
      .update(repos)
      .set({ alertsPaused: true })
      .where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    await db
      .update(issues)
      .set({ active: true, retiredReason: null, lastCheckedAt: new Date() })
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));
    await runMatchJob({
      db,
      transports,
      siteUrl: "http://localhost:3000",
      linkSecret: "0123456789abcdef",
      now: new Date(),
    });
    expect(await alertsFor(await issueIds())).toHaveLength(0);

    await db
      .update(repos)
      .set({ alertsPaused: false })
      .where(eq(repos.githubId, BigInt(REPO_GITHUB_ID)));
    await db
      .update(issues)
      .set({ lastCheckedAt: new Date() })
      .where(eq(issues.githubId, BigInt(ISSUE_ID)));
    await runMatchJob({
      db,
      transports,
      siteUrl: "http://localhost:3000",
      linkSecret: "0123456789abcdef",
      now: new Date(),
    });
    expect(await alertsFor(await issueIds())).toHaveLength(1);
  });
});
