import { type Db, issues, repos } from "@forkfirst/db";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { FeedRow } from "./feed";

export const SIMILAR_LIMIT = 5;
/** Title words used as search terms. More terms widen the match; the rank puts the closest first. */
const MAX_TERMS = 12;

/**
 * websearch_to_tsquery text built from an issue title: distinct words of three or more letters or digits,
 * joined with "or", so one shared word is enough to match. Postgres drops stop words. Null when no word is left.
 */
export function similarSearchText(title: string): string | null {
  const words = [...new Set(title.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])].slice(0, MAX_TERMS);
  return words.length > 0 ? words.join(" or ") : null;
}

/**
 * Open issues whose title or excerpt matches the words of this title, using Postgres full-text search.
 * The to_tsvector expression is the one in the issues_fts_idx index, so the GIN index serves the query.
 * Closed, opted-out and ineligible repos are excluded, as on the feed.
 */
export async function similarIssues(
  db: Db,
  issue: { id: number; title: string },
  limit = SIMILAR_LIMIT,
): Promise<FeedRow[]> {
  const text = similarSearchText(issue.title);
  if (!text) return [];
  const doc = sql`to_tsvector('english', coalesce(${issues.title}, '') || ' ' || coalesce(${issues.bodyExcerpt}, ''))`;
  const query = sql`websearch_to_tsquery('english', ${text})`;

  const rows = await db
    .select({
      id: issues.id,
      number: issues.number,
      title: issues.title,
      fullName: repos.fullName,
      primaryLanguage: repos.primaryLanguage,
      frameworks: repos.frameworkHints,
      kinds: issues.kinds,
      difficulty: issues.difficulty,
      stars: repos.stars,
      score: issues.score,
      comments: issues.comments,
      updatedAt: issues.updatedAt,
      createdAt: issues.createdAt,
      rank: sql<number>`ts_rank_cd(${doc}, ${query})`,
    })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(
      and(
        ne(issues.id, issue.id),
        eq(issues.active, true),
        eq(repos.optedOut, false),
        eq(repos.eligible, true),
        sql`${doc} @@ ${query}`,
      ),
    )
    .orderBy(desc(sql`ts_rank_cd(${doc}, ${query})`), desc(issues.score), desc(issues.id))
    .limit(limit);

  return rows.map(({ rank: _rank, ...r }) => ({ ...r, sortKey: r.score }));
}
