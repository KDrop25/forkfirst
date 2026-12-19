import { issues, labels } from "@forkfirst/db";
import { fullNameFromRepositoryUrl, labelNames, type SearchIssueItem } from "@forkfirst/github";
import { loadCatalogue, requiredSkillsFor } from "@forkfirst/skills";
import { sql } from "drizzle-orm";
import type { JobContext } from "./context.js";
import { defaultDifficultyRules, difficultyV2 } from "./difficulty/v2.js";
import { getRepo } from "./enrich.js";
import { labelsToKinds } from "./normalize.js";
import { scoreIssueV1 } from "./score.js";

export const BODY_EXCERPT_CHARS = 500;

let catalogueCache: ReturnType<typeof loadCatalogue> | null = null;
function skillCatalogue() {
  catalogueCache ??= loadCatalogue();
  return catalogueCache.skills;
}

export type StoreOutcome = "stored" | "skipped-repo" | "skipped-pr" | "skipped-invalid";

/**
 * Upserts one search result. Only eligible repos are stored. Content fields are refreshed on every sight,
 * but active/retired state is left alone: the re-check job owns that.
 */
export async function storeIssue(
  ctx: JobContext,
  aliases: ReadonlyMap<string, string>,
  item: SearchIssueItem,
): Promise<StoreOutcome> {
  if (item.pull_request) return "skipped-pr";
  const fullName = fullNameFromRepositoryUrl(item.repository_url);
  if (!fullName) return "skipped-invalid";

  const repo = await getRepo(ctx, fullName);
  if (!repo?.eligible) return "skipped-repo";

  const names = labelNames(item);
  const kinds = labelsToKinds(names, aliases);
  const body = item.body ?? "";
  const bodyLength = body.length;
  const updatedAt = new Date(item.updated_at);
  const now = ctx.now();

  const uniqueNames = [...new Set(names.map((n) => n.toLowerCase()))];
  if (uniqueNames.length > 0) {
    await ctx.db
      .insert(labels)
      .values(uniqueNames.map((name) => ({ name })))
      .onConflictDoUpdate({ target: labels.name, set: { seenCount: sql`${labels.seenCount} + 1` } });
  }

  const content = {
    title: item.title,
    bodyExcerpt: body.slice(0, BODY_EXCERPT_CHARS),
    bodyLength,
    labels: names,
    kinds,
    difficulty: difficultyV2(
      { kinds, title: item.title, body, bodyLength, repoStars: repo.stars },
      defaultDifficultyRules(),
    ).level,
    requiredSkills: requiredSkillsFor(
      {
        primaryLanguage: repo.primaryLanguage,
        languages: repo.languages,
        frameworkHints: repo.frameworkHints,
        kinds,
      },
      skillCatalogue(),
    ),
    comments: item.comments,
    updatedAt,
    score: scoreIssueV1(
      { updatedAt, pushedAt: repo.pushedAt, body, bodyLength, comments: item.comments },
      now,
    ).total,
  };

  await ctx.db
    .insert(issues)
    .values({
      githubId: BigInt(item.id),
      nodeId: item.node_id,
      repoId: repo.id,
      number: item.number,
      url: item.html_url,
      state: "open",
      labelledAt: now,
      lastCheckedAt: null,
      ...content,
    })
    .onConflictDoUpdate({ target: issues.githubId, set: content });

  return "stored";
}
