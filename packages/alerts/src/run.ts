import {
  alertChannels,
  alertsSent,
  type Db,
  issues,
  matchState,
  repos,
  savedFilters,
  users,
} from "@forkfirst/db";
import { and, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { ALERT_CAP_DEFAULT } from "./cap.js";
import type { IssueView } from "./criteria.js";
import { buildLinks } from "./links.js";
import { renderEmail, renderPush, renderTelegram } from "./messages.js";
import { type PlannerChannel, type PlannerFilter, planAlerts } from "./planner.js";
import type { DeliveryMode, QuietHours } from "./schedule.js";
import type { SendResult, Transports } from "./transports/types.js";

export interface MatchJobOptions {
  db: Db;
  transports: Transports;
  siteUrl: string;
  linkSecret: string;
  now: Date;
  cap?: number;
  /** How far back to look on the first run. */
  firstRunLookbackMs?: number;
  log?: (msg: string, meta?: Record<string, unknown>) => void;
}

export interface MatchJobResult {
  planned: number;
  sent: number;
  failed: number;
  queued: number;
}

const MATCH_KEY = "match";

/**
 * Matcher job: finds issues stored or rescored since the last run, plans alerts with planAlerts,
 * stores them in alerts_sent, then sends every alert whose time has come.
 * Idempotent: alerts_sent has a unique key per issue, user and channel.
 */
export async function runMatchJob(opts: MatchJobOptions): Promise<MatchJobResult> {
  const { db, now } = opts;
  const cap = opts.cap ?? ALERT_CAP_DEFAULT;
  const log = opts.log ?? (() => {});

  const [state] = await db.select().from(matchState).where(eq(matchState.key, MATCH_KEY));
  const since = state?.lastRunAt ?? new Date(now.getTime() - (opts.firstRunLookbackMs ?? 24 * 3600_000));

  const issueRows = await db
    .select({
      id: issues.id,
      title: issues.title,
      url: issues.url,
      number: issues.number,
      kinds: issues.kinds,
      difficulty: issues.difficulty,
      score: issues.score,
      createdAt: issues.createdAt,
      fullName: repos.fullName,
      primaryLanguage: repos.primaryLanguage,
      languages: repos.languages,
      frameworks: repos.frameworkHints,
      stars: repos.stars,
      alertCap: repos.alertCap,
    })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(
      and(
        eq(issues.active, true),
        eq(repos.optedOut, false),
        eq(repos.eligible, true),
        // A maintainer who paused alerts for the repo stops every new alert for its issues.
        eq(repos.alertsPaused, false),
        or(gt(issues.createdAt, since), gt(issues.lastCheckedAt, since)),
      ),
    )
    .limit(2000);

  const issueViews: IssueView[] = issueRows.map((r) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    fullName: r.fullName,
    number: r.number,
    kinds: r.kinds,
    difficulty: r.difficulty,
    primaryLanguage: r.primaryLanguage,
    languages: r.languages,
    frameworks: r.frameworks,
    stars: r.stars,
    score: r.score,
    createdAt: r.createdAt,
  }));

  const filterRows = await db
    .select({ f: savedFilters, userId: users.id })
    .from(savedFilters)
    .innerJoin(users, eq(users.id, savedFilters.userId))
    .where(and(eq(savedFilters.active, true), isNull(users.deletedAt)));
  const filters: PlannerFilter[] = filterRows.map(({ f }) => ({
    id: f.id,
    userId: f.userId,
    createdAt: f.createdAt,
    criteria: f.criteria,
    mode: f.deliveryMode as DeliveryMode,
    dailyHour: f.dailyHour,
    quiet: { enabled: f.quietEnabled, from: f.quietFrom, to: f.quietTo } satisfies QuietHours,
    timezone: f.timezone,
    channels: f.channels,
    active: f.active,
  }));

  const userIds = [...new Set(filters.map((f) => f.userId))];
  const channelRows = userIds.length
    ? await db.select().from(alertChannels).where(inArray(alertChannels.userId, userIds))
    : [];
  const channels: PlannerChannel[] = channelRows.map((c) => ({
    id: c.id,
    userId: c.userId,
    kind: c.kind,
    confirmed: c.confirmedAt !== null,
    pausedUntil: c.pausedUntil,
  }));

  const issueIds = issueViews.map((i) => i.id);
  const sentRows = issueIds.length
    ? await db
        .select({ issueId: alertsSent.issueId, userId: alertsSent.userId, channel: alertsSent.channel })
        .from(alertsSent)
        .where(inArray(alertsSent.issueId, issueIds))
    : [];
  const sentPerIssue = new Map<number, number>();
  const alreadySent = new Set<string>();
  for (const r of sentRows) {
    sentPerIssue.set(r.issueId, (sentPerIssue.get(r.issueId) ?? 0) + 1);
    alreadySent.add(`${r.issueId}:${r.userId}:${r.channel}`);
  }

  // Each repo sets its own cap (1 to 25). The default applies to any issue without one.
  const issueCaps = new Map(issueRows.map((r) => [r.id, r.alertCap]));
  const planned = planAlerts({
    issues: issueViews,
    filters,
    channels,
    sentPerIssue,
    alreadySent,
    now,
    cap,
    issueCaps,
  });
  const dueNow = planned.filter((p) => p.dueAt.getTime() <= now.getTime()).length;
  if (planned.length > 0) {
    await db
      .insert(alertsSent)
      .values(
        planned.map((p) => ({
          issueId: p.issueId,
          userId: p.userId,
          filterId: p.filterId,
          channel: p.channel,
          status: "queued",
          dueAt: p.dueAt,
        })),
      )
      .onConflictDoNothing();
    for (const p of planned) {
      await db
        .update(issues)
        .set({ sentCount: sql`${issues.sentCount} + 1` })
        .where(eq(issues.id, p.issueId));
    }
  }

  const flushed = await flushDue(opts, log);

  await db
    .insert(matchState)
    .values({ key: MATCH_KEY, lastRunAt: now })
    .onConflictDoUpdate({ target: matchState.key, set: { lastRunAt: now } });

  log("match run", { issues: issueViews.length, filters: filters.length, planned: planned.length, dueNow });
  return { planned: planned.length, ...flushed };
}

interface DueRow {
  id: number;
  issueId: number;
  userId: string | null;
  channel: string;
  filterId: number | null;
  fullName: string;
  number: number;
  title: string;
  url: string;
  kinds: string[];
  difficulty: number;
  score: number;
  createdAt: Date;
  filterName: string;
  primaryLanguage: string | null;
  languages: string[];
  frameworks: string[];
  stars: number;
}

/** Sends queued alerts that are due. Rows for one user, channel and filter go out as one message. */
async function flushDue(
  opts: MatchJobOptions,
  log: NonNullable<MatchJobOptions["log"]>,
): Promise<{ sent: number; failed: number; queued: number }> {
  const { db, now } = opts;
  const rows: DueRow[] = await db
    .select({
      id: alertsSent.id,
      issueId: alertsSent.issueId,
      userId: alertsSent.userId,
      channel: alertsSent.channel,
      filterId: alertsSent.filterId,
      fullName: repos.fullName,
      number: issues.number,
      title: issues.title,
      url: issues.url,
      kinds: issues.kinds,
      difficulty: issues.difficulty,
      score: issues.score,
      createdAt: issues.createdAt,
      filterName: savedFilters.name,
      primaryLanguage: repos.primaryLanguage,
      languages: repos.languages,
      frameworks: repos.frameworkHints,
      stars: repos.stars,
    })
    .from(alertsSent)
    .innerJoin(issues, eq(issues.id, alertsSent.issueId))
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .innerJoin(savedFilters, eq(savedFilters.id, alertsSent.filterId))
    .where(and(eq(alertsSent.status, "queued"), lte(alertsSent.dueAt, now), isNotNull(alertsSent.userId)))
    .limit(500);

  const groups = new Map<string, DueRow[]>();
  for (const r of rows) {
    if (!r.userId || r.filterId === null) continue;
    const key = `${r.userId}|${r.channel}|${r.filterId}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }

  let sent = 0;
  let failed = 0;
  let queued = 0;
  for (const group of groups.values()) {
    const first = group[0];
    if (!first?.userId) continue;
    const outcome = await sendGroup(opts, group, first, log);
    const ids = group.map((g) => g.id);
    if (outcome === "sent") {
      sent += ids.length;
      await db.update(alertsSent).set({ status: "sent", sentAt: now }).where(inArray(alertsSent.id, ids));
    } else if (outcome === "failed") {
      failed += ids.length;
      await db.update(alertsSent).set({ status: "failed" }).where(inArray(alertsSent.id, ids));
    } else {
      queued += ids.length;
    }
  }
  return { sent, failed, queued };
}

async function sendGroup(
  opts: MatchJobOptions,
  group: DueRow[],
  first: DueRow,
  log: NonNullable<MatchJobOptions["log"]>,
): Promise<"sent" | "failed" | "retry"> {
  const { db, transports } = opts;
  const userId = first.userId;
  if (!userId) return "failed";
  const channelRows = await db
    .select()
    .from(alertChannels)
    .where(
      and(
        eq(alertChannels.userId, userId),
        eq(alertChannels.kind, first.channel),
        isNotNull(alertChannels.confirmedAt),
        or(isNull(alertChannels.pausedUntil), lte(alertChannels.pausedUntil, opts.now)),
      ),
    );
  if (channelRows.length === 0) return "failed";

  const views: IssueView[] = group.map((g) => ({
    id: g.issueId,
    title: g.title,
    url: g.url,
    fullName: g.fullName,
    number: g.number,
    kinds: g.kinds,
    difficulty: g.difficulty,
    primaryLanguage: g.primaryLanguage,
    languages: g.languages,
    frameworks: g.frameworks,
    stars: g.stars,
    score: g.score,
    createdAt: g.createdAt,
  }));

  let anyOk = false;
  let anyRetry = false;
  for (const channel of channelRows) {
    const links = buildLinks({
      siteUrl: opts.siteUrl,
      secret: opts.linkSecret,
      userId,
      channelId: channel.id,
      nowSeconds: Math.floor(opts.now.getTime() / 1000),
    });
    const result = await sendOne(transports, channel, views, links, first.filterName);
    if (result.ok) anyOk = true;
    else if (result.gone) {
      await db.delete(alertChannels).where(eq(alertChannels.id, channel.id));
    } else if (result.retryable) anyRetry = true;
    if (!result.ok) log("alert send failed", { channel: channel.kind, reason: result.reason });
  }
  if (anyOk) return "sent";
  return anyRetry ? "retry" : "failed";
}

export async function sendOne(
  transports: Transports,
  channel: { kind: string; address: string; meta: Record<string, string> },
  views: IssueView[],
  links: ReturnType<typeof buildLinks>,
  filterName: string,
): Promise<SendResult> {
  if (channel.kind === "email") {
    if (!transports.email) return { ok: false, reason: "not_configured", retryable: true };
    const m = renderEmail(views, links, filterName);
    return transports.email.send({ to: channel.address, ...m });
  }
  if (channel.kind === "telegram") {
    if (!transports.telegram) return { ok: false, reason: "not_configured", retryable: true };
    return transports.telegram.send(channel.address, renderTelegram(views, links));
  }
  if (channel.kind === "push") {
    if (!transports.push) return { ok: false, reason: "not_configured", retryable: true };
    const { p256dh, auth } = channel.meta;
    if (!p256dh || !auth) return { ok: false, reason: "bad_subscription", retryable: false, gone: true };
    return transports.push.send({ endpoint: channel.address, p256dh, auth }, renderPush(views, links));
  }
  return { ok: false, reason: "unknown_channel", retryable: false };
}
