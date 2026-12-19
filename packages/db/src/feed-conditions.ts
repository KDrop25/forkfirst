import { eq, gte, inArray, type SQL, sql } from "drizzle-orm";
import { type FilterCriteria, issues, repos } from "./schema.js";

/** Postgres array literal as a text[] parameter. */
function textArray(values: readonly string[]): SQL {
  return sql`array[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::text[]`;
}

/** True when any value in a JSON array (case-insensitive) is one of the wanted values. */
function jsonArrayHas(column: SQL, wanted: readonly string[]): SQL {
  return sql`exists (select 1 from jsonb_array_elements_text(${column}) as j(v) where lower(j.v) = any(${textArray(wanted)}))`;
}

/**
 * The WHERE conditions behind the feed and saved filters. Used by the web feed, alerts and the MCP server,
 * so every surface shows the same issues for the same criteria. Expects issues joined to repos.
 */
export function feedConditions(c: FilterCriteria): SQL[] {
  const conditions: SQL[] = [eq(issues.active, true), eq(repos.optedOut, false), eq(repos.eligible, true)];
  if (c.languages.length) {
    conditions.push(
      sql`(${jsonArrayHas(sql`${repos.languages}`, c.languages)} or lower(${repos.primaryLanguage}) = any(${textArray(c.languages)}))`,
    );
  }
  if (c.frameworks.length) conditions.push(jsonArrayHas(sql`${repos.frameworkHints}`, c.frameworks));
  if (c.kinds.length) conditions.push(jsonArrayHas(sql`${issues.kinds}`, c.kinds));
  if (c.difficulties.length) conditions.push(inArray(issues.difficulty, c.difficulties));
  if (c.minStars > 0) conditions.push(gte(repos.stars, c.minStars));
  if (c.minScore > 0) conditions.push(gte(issues.score, c.minScore));
  return conditions;
}
