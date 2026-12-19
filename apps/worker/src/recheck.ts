import { issues } from "@forkfirst/db";
import { fetchLiveIssueStates, type IssueLiveState, retireReason } from "@forkfirst/github";
import { asc, eq, sql } from "drizzle-orm";
import type { JobContext } from "./context.js";

export interface RecheckSummary {
  checked: number;
  retired: number;
  rateLimited: boolean;
}

/**
 * Re-checks active issues in batches of 100 through GraphQL and retires any that are closed,
 * assigned, locked, or have an open linked pull request. Issues GitHub no longer returns are retired as "missing".
 */
export async function recheckOnce(ctx: JobContext): Promise<RecheckSummary> {
  const summary: RecheckSummary = { checked: 0, retired: 0, rateLimited: false };
  if (ctx.pacer.isPaused()) {
    summary.rateLimited = true;
    return summary;
  }

  const active = await ctx.db
    .select({ id: issues.id, nodeId: issues.nodeId })
    .from(issues)
    .where(eq(issues.active, true))
    .orderBy(asc(sql`${issues.lastCheckedAt} nulls first`));
  if (active.length === 0) return summary;

  let states: IssueLiveState[];
  try {
    ({ states } = await fetchLiveIssueStates(
      ctx.github,
      active.map((r) => r.nodeId),
    ));
  } catch (err) {
    ctx.log.error("recheck GraphQL request failed", { error: String(err) });
    return summary;
  }

  const byNode = new Map(states.map((s) => [s.nodeId, s]));
  const now = ctx.now();
  for (const row of active) {
    summary.checked += 1;
    const live = byNode.get(row.nodeId);
    const reason = live ? retireReason(live) : "missing";
    const patch = reason
      ? {
          active: false,
          retiredReason: reason,
          state: live?.state === "OPEN" ? "open" : "closed",
          hasAssignee: (live?.assigneeCount ?? 0) > 0,
          linkedPr: (live?.openLinkedPrCount ?? 0) > 0,
          lastCheckedAt: now,
        }
      : { lastCheckedAt: now, hasAssignee: false, linkedPr: false };
    if (reason) summary.retired += 1;
    await ctx.db.update(issues).set(patch).where(eq(issues.id, row.id));
  }

  ctx.log.info("recheck finished", { ...summary });
  return summary;
}
