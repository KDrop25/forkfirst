import { repos } from "@forkfirst/db";
import { fetchRepoSnapshot } from "@forkfirst/github";
import { eq } from "drizzle-orm";
import type { JobContext } from "./context.js";

export const REPO_CACHE_MS = 24 * 60 * 60 * 1000;

export type RepoRow = typeof repos.$inferSelect;

/**
 * Returns the stored repo row, refreshing it from GitHub when it is missing or older than 24 hours.
 * Returns null when GitHub does not know the repo. Ineligible repos (archived, fork, no licence)
 * are stored with eligible=false so they are not fetched again for another day.
 */
export async function getRepo(ctx: JobContext, fullName: string): Promise<RepoRow | null> {
  const [cached] = await ctx.db.select().from(repos).where(eq(repos.fullName, fullName)).limit(1);
  const nowMs = ctx.now().getTime();
  if (cached?.enrichedAt && nowMs - cached.enrichedAt.getTime() < REPO_CACHE_MS) return cached;

  const snap = await fetchRepoSnapshot(ctx.github, fullName);
  if (!snap) {
    ctx.log.debug("repo not found", { fullName });
    return null;
  }

  const now = ctx.now();
  const values = {
    githubId: BigInt(snap.githubId),
    fullName: snap.fullName,
    owner: snap.owner,
    name: snap.name,
    primaryLanguage: snap.primaryLanguage,
    languages: snap.languages,
    topics: snap.topics,
    license: snap.license,
    stars: snap.stars,
    archived: snap.archived,
    fork: snap.fork,
    pushedAt: snap.pushedAt,
    hasContributing: snap.hasContributing,
    frameworkHints: snap.frameworkHints,
    eligible: snap.eligible,
    enrichedAt: now,
    updatedAt: now,
  };
  const [row] = await ctx.db
    .insert(repos)
    .values(values)
    .onConflictDoUpdate({ target: repos.githubId, set: values })
    .returning();
  return row ?? null;
}
