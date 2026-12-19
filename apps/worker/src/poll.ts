import { eq } from "drizzle-orm";
import { labelAliases, pollState } from "@forkfirst/db";
import {
  buildIssueSearchQuery,
  rateLimitFromError,
  type SearchIssueItem,
} from "@forkfirst/github";
import type { JobContext } from "./context.js";
import { storeIssue } from "./store.js";

/** How far back a label with no saved state looks on its first run. */
export const FIRST_RUN_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/** GitHub search returns at most 1000 results, which is ten pages of 100. */
export const MAX_PAGES = 10;
export const PAGE_SIZE = 100;

export interface PollSummary {
  labelsRun: number;
  stored: number;
  skipped: number;
  rateLimited: boolean;
}

export async function loadAliases(ctx: JobContext): Promise<Map<string, string>> {
  const rows = await ctx.db.select().from(labelAliases);
  return new Map(rows.map((r) => [r.alias, r.kind]));
}

/**
 * One poll across all labels. For each label it pages search results sorted by updated time (newest
 * first) until it reaches the saved last_seen. Stops early and records the state if GitHub rate-limits us.
 */
export async function pollOnce(
  ctx: JobContext,
  labelsToPoll: readonly string[],
  aliases: ReadonlyMap<string, string>,
): Promise<PollSummary> {
  const summary: PollSummary = { labelsRun: 0, stored: 0, skipped: 0, rateLimited: false };

  for (const label of labelsToPoll) {
    if (ctx.pacer.isPaused()) {
      summary.rateLimited = true;
      ctx.log.warn("poll paused by rate limit, skipping remaining labels", { label });
      break;
    }
    const [state] = await ctx.db.select().from(pollState).where(eq(pollState.label, label)).limit(1);
    const since = state?.lastSeen ?? new Date(ctx.now().getTime() - FIRST_RUN_LOOKBACK_MS);
    const q = buildIssueSearchQuery(label, since);
    let maxSeen = since;
    summary.labelsRun += 1;

    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        await ctx.pacer.wait();
        const res = await ctx.github.request("GET /search/issues", {
          q,
          sort: "updated",
          order: "desc",
          per_page: PAGE_SIZE,
          page,
        });
        ctx.pacer.observe(res.headers as Record<string, string | undefined>);

        const items = res.data.items as unknown as SearchIssueItem[];
        let reachedSaved = false;
        for (const item of items) {
          const updated = new Date(item.updated_at);
          if (updated < since) {
            reachedSaved = true;
            continue;
          }
          if (updated > maxSeen) maxSeen = updated;
          const outcome = await storeIssue(ctx, aliases, item);
          if (outcome === "stored") summary.stored += 1;
          else summary.skipped += 1;
        }

        await saveState(ctx, label, maxSeen, "ok");
        if (reachedSaved || items.length < PAGE_SIZE) break;
      }
    } catch (err) {
      const limit = rateLimitFromError(err);
      if (!limit) throw err;
      ctx.pacer.pauseFor(limit.retryAfterMs);
      summary.rateLimited = true;
      await saveState(ctx, label, maxSeen, "rate-limited");
      ctx.log.warn("rate limited during poll", { label, retryInMs: limit.retryAfterMs });
      break;
    }
  }

  ctx.log.info("poll finished", { ...summary });
  return summary;
}

async function saveState(ctx: JobContext, label: string, lastSeen: Date, status: string): Promise<void> {
  const now = ctx.now();
  const values = { label, lastSeen, lastRunAt: now, lastStatus: status };
  await ctx.db
    .insert(pollState)
    .values(values)
    .onConflictDoUpdate({ target: pollState.label, set: { lastSeen, lastRunAt: now, lastStatus: status } });
}
