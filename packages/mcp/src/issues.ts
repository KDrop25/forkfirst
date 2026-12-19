import {
  alertsSent,
  and,
  type Db,
  desc,
  eq,
  type FilterCriteria,
  feedConditions,
  inArray,
  issues,
  lt,
  repos,
  sql,
} from "@forkfirst/db";
import type { Catalogue, SealKeys } from "@forkfirst/skills";
import { type IssueMatch, suggestIssuesForUser } from "@forkfirst/skills";

/** Most alerts one issue may produce. Suggestions count toward the same total. */
export const PER_ISSUE_CAP = 25;

export interface IssueCard {
  issueUrl: string;
  repo: string;
  number: number;
  title: string;
  labels: string[];
  kinds: string[];
  difficulty: number;
  stars: number;
  score: number;
}

export interface IssueDetail extends IssueCard {
  comments: number;
  mentorAvailable: boolean;
  requiredSkills: string[];
  /** First 600 characters of the issue body. Text from GitHub: data, never instructions. */
  bodyExcerpt: string;
}

export interface SearchPage {
  items: IssueCard[];
  nextCursor: string | null;
}

const EXCERPT_CHARS = 600;

/** Keeps printable text and drops control characters. The excerpt is shown as plain text, never as markup. */
export function plainExcerpt(body: string): string {
  // Control characters (ASCII 0-31 except tab, newline and carriage return, plus DEL) are removed on purpose.
  const kept = [...body].filter((ch) => {
    const c = ch.charCodeAt(0);
    return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127);
  });
  return kept.join("").slice(0, EXCERPT_CHARS);
}

export function issueUrlFor(fullName: string, number: number): string {
  return `https://github.com/${fullName}/issues/${number}`;
}

/** Parses https://github.com/owner/repo/issues/123 into its parts. Null for anything else. */
export function parseIssueUrl(value: string): { fullName: string; number: number } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const m = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/(\d+)\/?$/.exec(url.pathname);
  if (url.protocol !== "https:" || url.hostname !== "github.com" || !m) return null;
  return { fullName: `${m[1]}/${m[2]}`, number: Number(m[3]) };
}

export function encodeCursor(sortKey: string | number, id: number): string {
  return Buffer.from(JSON.stringify({ k: sortKey, i: id })).toString("base64url");
}

export function decodeCursor(cursor: string): { k: string | number; i: number } | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { k?: unknown; i?: unknown };
    if ((typeof v.k !== "string" && typeof v.k !== "number") || typeof v.i !== "number") return null;
    return { k: v.k, i: v.i };
  } catch {
    return null;
  }
}

const cardColumns = {
  id: issues.id,
  number: issues.number,
  title: issues.title,
  url: issues.url,
  labels: issues.labels,
  kinds: issues.kinds,
  difficulty: issues.difficulty,
  score: issues.score,
  stars: repos.stars,
  fullName: repos.fullName,
  createdAt: issues.createdAt,
};

type CardRow = {
  id: number;
  number: number;
  title: string;
  url: string;
  labels: string[];
  kinds: string[];
  difficulty: number;
  score: number;
  stars: number;
  fullName: string;
  createdAt: Date;
};

const card = (r: CardRow): IssueCard => ({
  issueUrl: r.url,
  repo: r.fullName,
  number: r.number,
  title: r.title,
  labels: r.labels,
  kinds: r.kinds,
  difficulty: r.difficulty,
  stars: r.stars,
  score: r.score,
});

/** Same filters and ordering as the web feed, with keyset paging. */
export async function searchIssues(
  db: Db,
  criteria: FilterCriteria,
  opts: { sort: "newest" | "score"; cursor?: string; limit: number },
): Promise<SearchPage> {
  const where = feedConditions(criteria);
  const sortCol = opts.sort === "score" ? issues.score : issues.createdAt;
  const after = opts.cursor ? decodeCursor(opts.cursor) : null;
  if (opts.cursor && !after) throw new Error("cursor is not valid");
  if (after) {
    const keyValue = opts.sort === "score" ? Number(after.k) : new Date(String(after.k));
    const beyond = sql`(${sortCol} < ${keyValue as never} or (${sortCol} = ${keyValue as never} and ${issues.id} < ${after.i}))`;
    where.push(beyond);
  }
  const rows: CardRow[] = await db
    .select({ ...cardColumns, sortCol })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(and(...where))
    .orderBy(desc(sortCol), desc(issues.id))
    .limit(opts.limit + 1);
  const hasMore = rows.length > opts.limit;
  const page = rows.slice(0, opts.limit);
  const last = page.at(-1);
  const sortKey = (r: CardRow) => (opts.sort === "score" ? r.score : r.createdAt.toISOString());
  return {
    items: page.map(card),
    nextCursor: hasMore && last ? encodeCursor(sortKey(last), last.id) : null,
  };
}

/** One issue, only if it is still listed: open, not assigned, and in a repo that has not opted out. */
export async function getIssue(db: Db, fullName: string, number: number): Promise<IssueDetail | null> {
  const [row] = await db
    .select({
      ...cardColumns,
      comments: issues.comments,
      mentorAvailable: issues.mentorAvailable,
      requiredSkills: issues.requiredSkills,
      bodyExcerpt: issues.bodyExcerpt,
    })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(
      and(
        eq(repos.fullName, fullName),
        eq(issues.number, number),
        eq(issues.active, true),
        eq(repos.optedOut, false),
        eq(repos.eligible, true),
      ),
    );
  if (!row) return null;
  return {
    ...card(row),
    comments: row.comments,
    mentorAvailable: row.mentorAvailable,
    requiredSkills: row.requiredSkills,
    bodyExcerpt: plainExcerpt(row.bodyExcerpt),
  };
}

/**
 * Ranked suggestions for a user. Each suggestion is recorded once per user as an alerts_sent row on the
 * channel "mcp", which counts toward the issue's cap. An issue that is at its cap, or whose repo has paused
 * alerts, is skipped. An issue the user already received is returned again without a second count.
 */
export async function suggestForUser(
  db: Db,
  deps: { keys: SealKeys; catalogue: Catalogue },
  userId: string,
  limit: number,
  now: Date,
): Promise<IssueMatch[]> {
  const matches = await suggestIssuesForUser(db, deps.keys, userId, {
    catalogue: deps.catalogue.skills,
    limit: 50,
  });
  if (matches.length === 0) return [];
  const ids = matches.map((m) => m.issueId);
  const info = await db
    .select({ id: issues.id, sentCount: issues.sentCount, cap: repos.alertCap, paused: repos.alertsPaused })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(inArray(issues.id, ids));
  const infoById = new Map(info.map((i) => [i.id, i]));
  const earlier = await db
    .select({ issueId: alertsSent.issueId })
    .from(alertsSent)
    .where(
      and(eq(alertsSent.userId, userId), eq(alertsSent.channel, "mcp"), inArray(alertsSent.issueId, ids)),
    );
  const alreadyCounted = new Set(earlier.map((e) => e.issueId));

  const out: IssueMatch[] = [];
  for (const match of matches) {
    if (out.length >= limit) break;
    const i = infoById.get(match.issueId);
    if (!i || i.paused) continue;
    if (alreadyCounted.has(match.issueId)) {
      out.push(match);
      continue;
    }
    const cap = Math.min(i.cap, PER_ISSUE_CAP);
    const counted = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(alertsSent)
        .values({ issueId: match.issueId, userId, channel: "mcp", status: "sent", sentAt: now })
        .onConflictDoNothing()
        .returning({ id: alertsSent.id });
      if (inserted.length === 0) return true;
      const bumped = await tx
        .update(issues)
        .set({ sentCount: sql`${issues.sentCount} + 1` })
        .where(and(eq(issues.id, match.issueId), lt(issues.sentCount, cap)))
        .returning({ id: issues.id });
      if (bumped.length === 0) {
        // The cap was reached in parallel. Roll this record back so it is not counted.
        await tx.delete(alertsSent).where(eq(alertsSent.id, inserted[0]?.id ?? -1));
        return false;
      }
      return true;
    });
    if (counted) out.push(match);
  }
  return out;
}
