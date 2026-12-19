import { repos } from "@forkfirst/db";
import { fetchQualitySnapshots, QUALITY_BATCH_SIZE } from "@forkfirst/github";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { JobContext } from "../context.js";
import { scoreRepoQuality } from "./score.js";

export const QUALITY_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
export const QUALITY_MAX_REPOS_PER_RUN = 100;

export interface QualitySummary {
  selected: number;
  scored: number;
  missing: number;
  rateLimited: boolean;
}

/**
 * Scores eligible repos that were never scored or were scored more than a week ago. Reads GitHub in batches
 * of QUALITY_BATCH_SIZE and stops early when the GraphQL quota is nearly gone.
 */
export async function qualityOnce(
  ctx: JobContext,
  maxRepos = QUALITY_MAX_REPOS_PER_RUN,
): Promise<QualitySummary> {
  const summary: QualitySummary = { selected: 0, scored: 0, missing: 0, rateLimited: false };
  const now = ctx.now();
  const stale = new Date(now.getTime() - QUALITY_REFRESH_MS);

  const due = await ctx.db
    .select({ id: repos.id, fullName: repos.fullName })
    .from(repos)
    .where(
      and(
        eq(repos.eligible, true),
        eq(repos.optedOut, false),
        or(isNull(repos.qualityComputedAt), lt(repos.qualityComputedAt, stale)),
      ),
    )
    .orderBy(sql`${repos.qualityComputedAt} asc nulls first`)
    .limit(maxRepos);
  summary.selected = due.length;

  for (let start = 0; start < due.length; start += QUALITY_BATCH_SIZE) {
    if (ctx.pacer.isPaused()) {
      summary.rateLimited = true;
      break;
    }
    const batch = due.slice(start, start + QUALITY_BATCH_SIZE);
    let result: Awaited<ReturnType<typeof fetchQualitySnapshots>>;
    try {
      result = await fetchQualitySnapshots(
        ctx.github,
        batch.map((r) => r.fullName),
      );
    } catch (err) {
      ctx.log.error("quality GraphQL request failed", { error: String(err) });
      break;
    }

    for (const row of batch) {
      const raw = result.byName.get(row.fullName);
      const computedAt = ctx.now();
      if (!raw) {
        summary.missing += 1;
        await ctx.db
          .update(repos)
          .set({ qualityScore: null, qualityComputedAt: computedAt })
          .where(eq(repos.id, row.id));
        continue;
      }
      const b = scoreRepoQuality(raw, computedAt);
      await ctx.db
        .update(repos)
        .set({
          qualityScore: b.total,
          medianFirstReplyHours: b.medianFirstReplyHours,
          firstTimerMergedShare: b.firstTimerMergedShare,
          lastReleaseAt: b.lastReleaseAt,
          qualityComputedAt: computedAt,
        })
        .where(eq(repos.id, row.id));
      summary.scored += 1;
    }
    if (result.remaining <= 1) {
      summary.rateLimited = true;
      break;
    }
  }

  ctx.log.info("quality finished", { ...summary });
  return summary;
}
