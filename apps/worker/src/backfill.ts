import { type Db, issues, repos } from "@forkfirst/db";
import { asc, eq, sql } from "drizzle-orm";
import { deriveIssueFields } from "./derive.js";

/**
 * Fills required_skills for issues stored before the column was computed. It walks issues in id order, in
 * batches, so it can stop and resume, and it selects only issues whose list is still empty, so running it again
 * is safe. Issues that genuinely match no skill keep an empty list.
 */
export async function backfillRequiredSkills(
  db: Db,
  opts: { batchSize?: number } = {},
): Promise<{ scanned: number; updated: number }> {
  const batchSize = opts.batchSize ?? 500;
  let cursor = 0;
  let scanned = 0;
  let updated = 0;
  for (;;) {
    const batch = await db
      .select({
        id: issues.id,
        title: issues.title,
        kinds: issues.kinds,
        bodyExcerpt: issues.bodyExcerpt,
        bodyLength: issues.bodyLength,
        stars: repos.stars,
        primaryLanguage: repos.primaryLanguage,
        languages: repos.languages,
        frameworkHints: repos.frameworkHints,
      })
      .from(issues)
      .innerJoin(repos, eq(repos.id, issues.repoId))
      .where(sql`${issues.id} > ${cursor} AND ${issues.requiredSkills} = '[]'::jsonb`)
      .orderBy(asc(issues.id))
      .limit(batchSize);
    if (batch.length === 0) break;

    for (const row of batch) {
      scanned += 1;
      cursor = row.id;
      const { requiredSkills } = deriveIssueFields({
        kinds: row.kinds,
        title: row.title,
        body: row.bodyExcerpt,
        bodyLength: row.bodyLength,
        repo: {
          stars: row.stars,
          primaryLanguage: row.primaryLanguage,
          languages: row.languages,
          frameworkHints: row.frameworkHints,
        },
      });
      if (requiredSkills.length === 0) continue;
      await db.update(issues).set({ requiredSkills }).where(eq(issues.id, row.id));
      updated += 1;
    }
    if (batch.length < batchSize) break;
  }
  return { scanned, updated };
}
