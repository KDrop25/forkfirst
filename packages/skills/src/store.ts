import {
  accounts,
  alertChannels,
  type Db,
  githubSkillCache,
  issues,
  quizAttempts,
  quizQuestions,
  repos,
  savedFilters,
  skills as skillsTable,
  userSkills,
  users,
} from "@forkfirst/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Catalogue, QuizQuestion, Skill } from "./catalogue.js";
import { GITHUB_CACHE_DAYS, type GithubHistoryResult, type GithubSuggestion } from "./github-history.js";
import { isLevel, type Level, type SkillSource } from "./levels.js";
import { type IssueMatch, type MatchableIssue, rankIssues } from "./matcher.js";
import { blindIndex, open, type SealKeys, seal } from "./seal.js";

/** Writes the catalogue (skills and quiz questions) to the database. Safe to run on every start. */
export async function syncCatalogue(db: Db, catalogue: Catalogue): Promise<void> {
  if (catalogue.skills.length > 0) {
    await db
      .insert(skillsTable)
      .values(
        catalogue.skills.map((s: Skill) => ({
          slug: s.slug,
          name: s.name,
          category: s.category,
          aliases: s.aliases,
        })),
      )
      .onConflictDoUpdate({
        target: skillsTable.slug,
        set: {
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          aliases: sql`excluded.aliases`,
        },
      });
  }
  if (catalogue.questions.length > 0) {
    await db
      .insert(quizQuestions)
      .values(
        catalogue.questions.map((q: QuizQuestion) => ({
          id: q.id,
          skill: q.skill,
          difficulty: q.difficulty,
          prompt: q.prompt,
          options: q.options,
          answer: q.answer,
          active: true,
        })),
      )
      .onConflictDoUpdate({
        target: quizQuestions.id,
        set: {
          skill: sql`excluded.skill`,
          difficulty: sql`excluded.difficulty`,
          prompt: sql`excluded.prompt`,
          options: sql`excluded.options`,
          answer: sql`excluded.answer`,
          active: sql`excluded.active`,
        },
      });
  }
}

export interface ProfileEntry {
  slug: string;
  level: Level;
  source: SkillSource;
  confirmedAt: Date | null;
}

/** Decrypts one user's skill rows. The profile is small, so it is read and decrypted in one go. */
export async function loadProfile(db: Db, keys: SealKeys, userId: string): Promise<ProfileEntry[]> {
  const rows = await db.select().from(userSkills).where(eq(userSkills.userId, userId)).orderBy(userSkills.id);
  const entries: ProfileEntry[] = [];
  for (const row of rows) {
    const payload = JSON.parse(open(keys, row.sealed)) as { skill?: unknown; level?: unknown };
    if (typeof payload.skill !== "string" || !isLevel(payload.level)) continue;
    entries.push({
      slug: payload.skill,
      level: payload.level,
      source: row.source as SkillSource,
      confirmedAt: row.confirmedAt,
    });
  }
  return entries;
}

export interface SkillInput {
  slug: string;
  level: Level;
  source: SkillSource;
  /** Form and quiz entries are confirmed when saved. GitHub and MCP suggestions wait for the user. */
  confirmed: boolean;
}

/** Inserts or replaces one entry per skill for the user. The slug is validated by the caller against the catalogue. */
export async function saveSkills(
  db: Db,
  keys: SealKeys,
  userId: string,
  inputs: SkillInput[],
): Promise<void> {
  const now = new Date();
  for (const input of inputs) {
    const sealed = seal(keys, JSON.stringify({ skill: input.slug, level: input.level }));
    await db
      .insert(userSkills)
      .values({
        userId,
        skillHash: blindIndex(keys, input.slug),
        sealed,
        source: input.source,
        confirmedAt: input.confirmed ? now : null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userSkills.userId, userSkills.skillHash],
        set: {
          sealed,
          source: input.source,
          confirmedAt: input.confirmed ? now : null,
          updatedAt: now,
        },
      });
  }
}

export async function removeSkill(db: Db, keys: SealKeys, userId: string, slug: string): Promise<void> {
  await db
    .delete(userSkills)
    .where(and(eq(userSkills.userId, userId), eq(userSkills.skillHash, blindIndex(keys, slug))));
}

/** Confirms a GitHub or MCP suggestion the user has accepted. */
export async function confirmSkill(db: Db, keys: SealKeys, userId: string, slug: string): Promise<void> {
  await db
    .update(userSkills)
    .set({ confirmedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(userSkills.userId, userId), eq(userSkills.skillHash, blindIndex(keys, slug))));
}

export async function lastQuizStart(db: Db, userId: string, skill: string): Promise<Date | null> {
  const [row] = await db
    .select({ createdAt: quizAttempts.createdAt })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.skill, skill)))
    .orderBy(desc(quizAttempts.createdAt))
    .limit(1);
  return row?.createdAt ?? null;
}

export async function activeQuestions(db: Db, skill: string): Promise<QuizQuestion[]> {
  const rows = await db
    .select()
    .from(quizQuestions)
    .where(and(eq(quizQuestions.skill, skill), eq(quizQuestions.active, true)))
    .orderBy(quizQuestions.id);
  return rows.map((r) => ({
    id: r.id,
    skill: r.skill,
    difficulty: r.difficulty,
    prompt: r.prompt,
    options: r.options,
    answer: r.answer,
  }));
}

/** Read the question set for an attempt, answer key included, so the server can score. Never render this to a client. */
export async function questionsByIds(db: Db, ids: string[]): Promise<QuizQuestion[]> {
  if (ids.length === 0) return [];
  const rows = await db.select().from(quizQuestions).where(inArray(quizQuestions.id, ids));
  return rows.map((r) => ({
    id: r.id,
    skill: r.skill,
    difficulty: r.difficulty,
    prompt: r.prompt,
    options: r.options,
    answer: r.answer,
  }));
}

export async function cacheGithubHistory(
  db: Db,
  keys: SealKeys,
  userId: string,
  result: GithubHistoryResult,
): Promise<void> {
  const expiresAt = new Date(result.fetchedAt.getTime() + GITHUB_CACHE_DAYS * 24 * 3600 * 1000);
  const sealed = seal(keys, JSON.stringify({ suggestions: result.suggestions, truncated: result.truncated }));
  await db
    .insert(githubSkillCache)
    .values({ userId, sealed, fetchedAt: result.fetchedAt, expiresAt })
    .onConflictDoUpdate({
      target: githubSkillCache.userId,
      set: { sealed, fetchedAt: result.fetchedAt, expiresAt },
    });
}

/** Returns the cached GitHub mapping while it is less than 7 days old, otherwise null. */
export async function readGithubHistoryCache(
  db: Db,
  keys: SealKeys,
  userId: string,
  now: Date,
): Promise<{ suggestions: GithubSuggestion[]; truncated: boolean; fetchedAt: Date } | null> {
  const [row] = await db.select().from(githubSkillCache).where(eq(githubSkillCache.userId, userId)).limit(1);
  if (!row || row.expiresAt.getTime() <= now.getTime()) return null;
  const payload = JSON.parse(open(keys, row.sealed)) as {
    suggestions: GithubSuggestion[];
    truncated: boolean;
  };
  return { ...payload, fetchedAt: row.fetchedAt };
}

/** Everything the user has, as plain JSON. Used by the account export. Derived caches are left out. */
export async function exportAccount(db: Db, keys: SealKeys, userId: string) {
  const [user] = await db
    .select({ email: users.email, name: users.name, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) throw new Error("account not found");
  const profile = await loadProfile(db, keys, userId);
  const attempts = await db
    .select({
      skill: quizAttempts.skill,
      score: quizAttempts.score,
      total: quizAttempts.total,
      level: quizAttempts.level,
      status: quizAttempts.status,
      createdAt: quizAttempts.createdAt,
    })
    .from(quizAttempts)
    .where(eq(quizAttempts.userId, userId))
    .orderBy(quizAttempts.createdAt);
  const filters = await db
    .select({
      name: savedFilters.name,
      criteria: savedFilters.criteria,
      deliveryMode: savedFilters.deliveryMode,
      active: savedFilters.active,
    })
    .from(savedFilters)
    .where(eq(savedFilters.userId, userId));
  const channels = await db
    .select({
      kind: alertChannels.kind,
      address: alertChannels.address,
      confirmedAt: alertChannels.confirmedAt,
    })
    .from(alertChannels)
    .where(eq(alertChannels.userId, userId));
  const linked = await db
    .select({ provider: accounts.provider })
    .from(accounts)
    .where(eq(accounts.userId, userId));
  return {
    exportedAt: new Date().toISOString(),
    account: { email: user.email, name: user.name, createdAt: user.createdAt.toISOString() },
    signInProviders: linked.map((a) => a.provider),
    skills: profile.map((p) => ({
      skill: p.slug,
      level: p.level,
      source: p.source,
      confirmed: p.confirmedAt !== null,
    })),
    quizAttempts: attempts.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    savedFilters: filters,
    alertChannels: channels,
  };
}

/**
 * Deletes the account. Sessions, sign-in links, skills, quiz attempts, GitHub cache, saved filters, alert
 * channels and sent-alert records all reference users with ON DELETE CASCADE, so one delete removes them all.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await db.delete(users).where(eq(users.id, userId));
}

export interface SuggestOptions {
  catalogue: readonly Skill[];
  limit?: number;
}

/**
 * Issues ranked for one user. Only confirmed skills count. Opted-out repos and inactive issues are left out.
 * Exposed on the site (/for-me) and meant for the MCP server's suggest_issues_for_me tool.
 */
export async function suggestIssuesForUser(
  db: Db,
  keys: SealKeys,
  userId: string,
  opts: SuggestOptions,
): Promise<IssueMatch[]> {
  const profile = (await loadProfile(db, keys, userId))
    .filter((p) => p.confirmedAt !== null)
    .map((p) => ({ slug: p.slug, level: p.level }));
  if (profile.length === 0) return [];
  const slugs = profile.map((p) => p.slug);
  const rows = await db
    .select({
      id: issues.id,
      title: issues.title,
      url: issues.url,
      labels: issues.labels,
      difficulty: issues.difficulty,
      requiredSkills: issues.requiredSkills,
      repo: repos.fullName,
    })
    .from(issues)
    .innerJoin(repos, eq(issues.repoId, repos.id))
    .where(
      and(
        eq(issues.active, true),
        eq(repos.optedOut, false),
        sql`${issues.requiredSkills} ?| array[${sql.join(
          slugs.map((s) => sql`${s}`),
          sql`, `,
        )}]::text[]`,
      ),
    )
    .limit(2000);
  const candidates: MatchableIssue[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    repo: r.repo,
    labels: r.labels,
    difficulty: r.difficulty,
    requiredSkills: r.requiredSkills,
  }));
  return rankIssues(candidates, profile, opts.catalogue, opts.limit);
}
