import { issues, repos } from "@forkfirst/db";
import { retireReason } from "@forkfirst/github";
import type { IssueSnapshot, ParsedEvent } from "@forkfirst/github-app";
import { and, eq, sql } from "drizzle-orm";
import type { JobContext } from "./context.js";
import { deriveIssueFields } from "./derive.js";
import { getRepo } from "./enrich.js";
import { labelsToKinds } from "./normalize.js";
import { storeIssue } from "./store.js";

export type EventOutcome =
  "stored" | "retired" | "relabelled" | "skipped-repo" | "skipped-stale" | "skipped-unknown";

/**
 * Applies one webhook event to the issues table. Reads only from GitHub's payload and the database;
 * it never calls GitHub for writes. Returns the outcome so the caller can decide whether to run the matcher.
 */
export async function applyGitHubEvent(
  ctx: JobContext,
  aliases: ReadonlyMap<string, string>,
  event: ParsedEvent,
): Promise<EventOutcome> {
  if (event.kind === "label") return applyLabelEvent(ctx, aliases, event);
  return applyIssueEvent(ctx, aliases, event.action, event.issue, event.repoFullName, event.installationId);
}

async function recordInstallation(
  ctx: JobContext,
  repoId: number,
  installationId: number | null,
): Promise<void> {
  if (installationId === null) return;
  await ctx.db.update(repos).set({ appInstallationId: installationId }).where(eq(repos.id, repoId));
}

async function applyIssueEvent(
  ctx: JobContext,
  aliases: ReadonlyMap<string, string>,
  action: string,
  issue: IssueSnapshot,
  repoFullName: string,
  installationId: number | null,
): Promise<EventOutcome> {
  const repo = await getRepo(ctx, repoFullName);
  if (!repo) return "skipped-repo";
  await recordInstallation(ctx, repo.id, installationId);
  if (!repo.eligible) return "skipped-repo";

  const [existing] = await ctx.db
    .select({ id: issues.id, updatedAt: issues.updatedAt, linkedPr: issues.linkedPr })
    .from(issues)
    .where(eq(issues.githubId, BigInt(issue.id)))
    .limit(1);

  // Deliveries can arrive out of order. An event older than what we already stored is stale.
  const payloadUpdated = Date.parse(issue.updated_at);
  if (existing && existing.updatedAt.getTime() > payloadUpdated) return "skipped-stale";

  const now = ctx.now();
  if (action === "deleted" || action === "transferred") {
    if (!existing) return "skipped-unknown";
    await ctx.db
      .update(issues)
      .set({ active: false, retiredReason: action, lastCheckedAt: now })
      .where(eq(issues.id, existing.id));
    return "retired";
  }

  if (issue.state === "closed") {
    if (!existing) return "skipped-unknown";
    await ctx.db
      .update(issues)
      .set({
        state: "closed",
        active: false,
        retiredReason: "closed",
        updatedAt: new Date(payloadUpdated),
        lastCheckedAt: now,
      })
      .where(eq(issues.id, existing.id));
    return "retired";
  }

  // Open issue: store or refresh the content through the same path the poller uses, then apply the retire rules.
  const stored = await storeIssue(ctx, aliases, issue);
  if (stored !== "stored") return stored === "skipped-repo" ? "skipped-repo" : "skipped-unknown";

  const reason = retireReason({
    nodeId: issue.node_id,
    state: "OPEN",
    locked: issue.locked,
    assigneeCount: issue.assignees.length,
    openLinkedPrCount: existing?.linkedPr ? 1 : 0,
  });
  await ctx.db
    .update(issues)
    .set({
      state: "open",
      active: reason === null,
      retiredReason: reason,
      hasAssignee: issue.assignees.length > 0,
      lastCheckedAt: now,
    })
    .where(eq(issues.githubId, BigInt(issue.id)));
  return reason === null ? "stored" : "retired";
}

async function applyLabelEvent(
  ctx: JobContext,
  aliases: ReadonlyMap<string, string>,
  event: Extract<ParsedEvent, { kind: "label" }>,
): Promise<EventOutcome> {
  const repo = await getRepo(ctx, event.repoFullName);
  if (!repo) return "skipped-repo";
  await recordInstallation(ctx, repo.id, event.installationId);
  if (!repo.eligible) return "skipped-repo";

  // A rename is "edited" with a previous name. A deletion removes the name. Anything else changes nothing here.
  const oldName =
    event.action === "edited" ? event.previousName : event.action === "deleted" ? event.label : null;
  if (!oldName) return "skipped-unknown";
  const newName = event.action === "edited" ? event.label : null;

  const affected = await ctx.db
    .select({
      id: issues.id,
      labels: issues.labels,
      title: issues.title,
      bodyExcerpt: issues.bodyExcerpt,
      bodyLength: issues.bodyLength,
    })
    .from(issues)
    .where(and(eq(issues.repoId, repo.id), sql`${issues.labels} @> ${JSON.stringify([oldName])}::jsonb`));
  if (affected.length === 0) return "skipped-unknown";

  const now = ctx.now();
  for (const row of affected) {
    const names = [
      ...new Set(row.labels.map((n) => (n === oldName ? newName : n)).filter((n): n is string => !!n)),
    ];
    const kinds = labelsToKinds(names, aliases);
    // Difficulty and required skills depend on the kinds, so they change with the labels. The stored excerpt is
    // the only body text we keep, so the keyword rules see the excerpt here, not the full body as at ingest.
    const derived = deriveIssueFields({
      kinds,
      title: row.title,
      body: row.bodyExcerpt,
      bodyLength: row.bodyLength,
      repo,
    });
    await ctx.db
      .update(issues)
      .set({ labels: names, kinds, ...derived, lastCheckedAt: now })
      .where(eq(issues.id, row.id));
  }
  return "relabelled";
}
