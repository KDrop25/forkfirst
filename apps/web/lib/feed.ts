import { type Db, type FilterCriteria, issues, repos } from "@forkfirst/db";
import { and, count, desc, eq, gte, inArray, lt, or, type SQL, sql } from "drizzle-orm";
import type { Sort } from "./criteria";

export interface FeedRow {
  id: number;
  number: number;
  title: string;
  fullName: string;
  primaryLanguage: string | null;
  frameworks: string[];
  kinds: string[];
  difficulty: number;
  stars: number;
  score: number;
  comments: number;
  updatedAt: Date;
  createdAt: Date;
  sortKey: string | number;
}

export interface FeedPage {
  rows: FeedRow[];
  total: number;
  nextCursor: string | null;
}

const PAGE_SIZE = 25;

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

/** Cursor = base64url of the last row's sort key and id. Keyset paging keeps the list stable as it grows. */
export function encodeCursor(sortKey: string | number, id: number): string {
  return Buffer.from(JSON.stringify({ k: sortKey, i: id })).toString("base64url");
}

export function decodeCursor(cursor: string | undefined): { k: string | number; i: number } | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { k?: unknown; i?: unknown };
    if ((typeof v.k !== "string" && typeof v.k !== "number") || typeof v.i !== "number") return null;
    return { k: v.k, i: v.i };
  } catch {
    return null;
  }
}

export async function queryFeed(
  db: Db,
  criteria: FilterCriteria,
  sort: Sort,
  cursor?: string,
): Promise<FeedPage> {
  const where = feedConditions(criteria);
  const after = decodeCursor(cursor);
  const sortCol = sort === "score" ? issues.score : issues.createdAt;
  if (after) {
    const keyValue = sort === "score" ? Number(after.k) : new Date(String(after.k));
    // Keyset condition: strictly after the cursor row in sort order, ties broken by id.
    const afterCursor = or(
      lt(sortCol, keyValue as never),
      and(eq(sortCol, keyValue as never), lt(issues.id, after.i)),
    );
    if (afterCursor) where.push(afterCursor);
  }

  const [{ total = 0 } = {}] = await db
    .select({ total: count() })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(and(...feedConditions(criteria)));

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
      sortCol,
    })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(and(...where))
    .orderBy(desc(sortCol), desc(issues.id))
    .limit(PAGE_SIZE + 1);

  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE).map((r) => {
    const sortKey = sort === "score" ? r.score : r.createdAt.toISOString();
    return { ...r, sortKey };
  });
  const last = page.at(-1);
  return {
    rows: page,
    total: Number(total),
    nextCursor: hasMore && last ? encodeCursor(last.sortKey, last.id) : null,
  };
}

export async function countActiveIssues(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(and(eq(issues.active, true), eq(repos.optedOut, false), eq(repos.eligible, true)));
  return Number(row?.n ?? 0);
}
