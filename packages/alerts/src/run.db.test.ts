import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  alertChannels,
  alertsSent,
  createDb,
  type Db,
  issues,
  matchState,
  repos,
  runMigrations,
  savedFilters,
  users,
} from "@forkfirst/db";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALERT_CAP_DEFAULT } from "./cap.js";
import { runMatchJob } from "./run.js";
import { createFakeTransports } from "./transports/fake.js";

// Runs only when DATABASE_URL points at a disposable Postgres. It applies the migrations itself.
const DATABASE_URL = process.env.DATABASE_URL;

describe.skipIf(!DATABASE_URL)("runMatchJob against Postgres", () => {
  let db: Db;
  let pool: { end: () => Promise<void> };
  let dir: string;
  let outbox: string;
  const tag = `m${Date.now()}`;
  const LANG = `lang-${tag}`;
  const userIds: string[] = [];
  const repoIds: number[] = [];
  const issueIds: number[] = [];

  beforeAll(async () => {
    const created = createDb(DATABASE_URL as string);
    db = created.db;
    pool = created.pool;
    await runMigrations(db);
    // The digest case runs the matcher 61 minutes ahead; a leftover watermark would hide new issues on the next run.
    await db.delete(matchState);
    dir = mkdtempSync(path.join(tmpdir(), "ff-match-"));
    outbox = path.join(dir, "outbox.jsonl");
  });

  afterAll(async () => {
    if (issueIds.length) await db.delete(alertsSent).where(inArray(alertsSent.issueId, issueIds));
    if (issueIds.length) await db.delete(issues).where(inArray(issues.id, issueIds));
    if (repoIds.length) await db.delete(repos).where(inArray(repos.id, repoIds));
    if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
    await pool.end();
    rmSync(dir, { recursive: true, force: true });
  });

  async function makeUser(n: number): Promise<string> {
    const id = `u-${tag}-${n}`;
    await db.insert(users).values({ id, email: `${id}@example.test`, emailVerified: new Date() });
    userIds.push(id);
    await db
      .insert(alertChannels)
      .values({ userId: id, kind: "email", address: `${id}@example.test`, confirmedAt: new Date() });
    await db.insert(savedFilters).values({
      userId: id,
      name: `filter ${n}`,
      criteria: { languages: [LANG], frameworks: [], kinds: [], difficulties: [], minStars: 0, minScore: 0 },
      channels: ["email"],
      timezone: n % 2 ? "Europe/London" : "Asia/Tokyo",
    });
    return id;
  }

  async function makeIssue(n: number, extra: Partial<typeof issues.$inferInsert> = {}): Promise<number> {
    if (repoIds.length === 0) {
      const [r] = await db
        .insert(repos)
        .values({
          githubId: BigInt(Date.now()),
          fullName: `acme/${tag}`,
          owner: "acme",
          name: tag,
          languages: [LANG],
          stars: 50,
          eligible: true,
        })
        .returning({ id: repos.id });
      if (r) repoIds.push(r.id);
    }
    const [row] = await db
      .insert(issues)
      .values({
        githubId: BigInt(Date.now() * 1000 + n),
        nodeId: `I_${tag}_${n}`,
        repoId: repoIds[0] as number,
        number: 9000 + n,
        url: `https://github.com/acme/${tag}/issues/${9000 + n}`,
        title: `Issue ${n} ${tag}`,
        kinds: ["bug"],
        difficulty: 2,
        score: 70,
        updatedAt: new Date(),
        ...extra,
      })
      .returning({ id: issues.id });
    if (!row) throw new Error("issue not created");
    issueIds.push(row.id);
    return row.id;
  }

  it("delivers a new issue once to a confirmed channel and never twice", async () => {
    const userId = await makeUser(1);
    await new Promise((r) => setTimeout(r, 20));
    const issueId = await makeIssue(1);
    const transports = createFakeTransports({ outboxFile: outbox });
    const base = {
      db,
      transports,
      siteUrl: "https://forkfirst.example",
      linkSecret: "integration-test-secret-0123",
    };

    const first = await runMatchJob({ ...base, now: new Date() });
    expect(first.sent).toBeGreaterThanOrEqual(1);
    const lines = readFileSync(outbox, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const mine = lines.filter((m) => m.to === `${userId}@example.test`);
    expect(mine).toHaveLength(1);
    expect(mine[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

    const rows = await db.select().from(alertsSent).where(eq(alertsSent.issueId, issueId));
    expect(rows.find((r) => r.userId === userId)?.status).toBe("sent");

    await runMatchJob({ ...base, now: new Date() });
    const again = readFileSync(outbox, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(again.filter((m) => m.to === `${userId}@example.test`)).toHaveLength(1);
  });

  it("caps one issue at 25 alerts across 30 users", async () => {
    const cap = ALERT_CAP_DEFAULT;
    const userSet: string[] = [];
    for (let n = 2; n <= 31; n++) userSet.push(await makeUser(n));
    await new Promise((r) => setTimeout(r, 20));
    const issueId = await makeIssue(99, { score: 90 });
    const transports = createFakeTransports({ outboxFile: outbox });
    await runMatchJob({
      db,
      transports,
      siteUrl: "https://forkfirst.example",
      linkSecret: "integration-test-secret-0123",
      now: new Date(),
    });
    const rows = await db.select().from(alertsSent).where(eq(alertsSent.issueId, issueId));
    expect(rows.length).toBe(cap);
    expect(rows.filter((r) => r.status === "sent").length).toBe(cap);
    expect(userSet.length).toBe(30);
  });

  it("holds an hourly digest until its slot, then sends both issues in one message", async () => {
    const userId = await makeUser(40);
    // Replace the instant filter from makeUser with an hourly digest.
    await db.delete(savedFilters).where(eq(savedFilters.userId, userId));
    await db.insert(savedFilters).values({
      userId,
      name: "hourly digest",
      criteria: { languages: [LANG], frameworks: [], kinds: [], difficulties: [], minStars: 0, minScore: 0 },
      deliveryMode: "hourly",
      channels: ["email"],
      timezone: "UTC",
    });
    // As above: the matcher only takes issues created after the filter.
    await new Promise((r) => setTimeout(r, 20));
    const issueA = await makeIssue(41);
    const issueB = await makeIssue(42);
    const transports = createFakeTransports({ outboxFile: outbox });
    const base = {
      db,
      transports,
      siteUrl: "https://forkfirst.example",
      linkSecret: "integration-test-secret-0123",
    };
    const mineOut = () =>
      readFileSync(outbox, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
        .filter((m) => m.to === `${userId}@example.test`);

    const start = new Date();
    await runMatchJob({ ...base, now: start });
    expect(mineOut()).toHaveLength(0);
    const queued = await db
      .select()
      .from(alertsSent)
      .where(and(eq(alertsSent.userId, userId), inArray(alertsSent.issueId, [issueA, issueB])));
    expect(queued).toHaveLength(2);
    expect(queued.every((r) => r.status === "queued")).toBe(true);

    // The next hourly slot is at most 60 minutes away, so 61 minutes later it is always due.
    const later = new Date(start.getTime() + 61 * 60_000);
    await runMatchJob({ ...base, now: later });
    const sentToUser = mineOut();
    expect(sentToUser).toHaveLength(1);
    expect(sentToUser[0].text).toContain(`Issue 41 ${tag}`);
    expect(sentToUser[0].text).toContain(`Issue 42 ${tag}`);
    const after = await db
      .select()
      .from(alertsSent)
      .where(and(eq(alertsSent.userId, userId), inArray(alertsSent.issueId, [issueA, issueB])));
    expect(after.every((r) => r.status === "sent")).toBe(true);

    await runMatchJob({ ...base, now: new Date(later.getTime() + 60 * 60_000) });
    expect(mineOut()).toHaveLength(1);
  });
});
