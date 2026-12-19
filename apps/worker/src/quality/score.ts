import type { QualityIssue, QualityPull, QualityRepoRaw } from "@forkfirst/github";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Associations that count as a maintainer replying. */
export const MAINTAINER_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
/** Associations for a contributor whose first merged pull request this is. */
export const FIRST_TIMER_ASSOCIATIONS = new Set(["FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER"]);

export const FIRST_TIMER_WINDOW_DAYS = 90;

export interface QualityBreakdown {
  replyPoints: number;
  firstTimerPoints: number;
  releasePoints: number;
  total: number;
  medianFirstReplyHours: number | null;
  firstTimerMergedShare: number | null;
  lastReleaseAt: Date | null;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Median of a list of numbers, or null for an empty list. Even-length lists average the two middle values. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Hours from the issue opening to the first maintainer comment, or null when no maintainer has replied in the sample. */
export function firstMaintainerReplyHours(issue: QualityIssue): number | null {
  const opened = Date.parse(issue.createdAt);
  let first: number | null = null;
  for (const c of issue.comments) {
    if (!MAINTAINER_ASSOCIATIONS.has(c.authorAssociation)) continue;
    const at = Date.parse(c.createdAt);
    if (at < opened) continue;
    if (first === null || at < first) first = at;
  }
  return first === null ? null : (first - opened) / HOUR_MS;
}

/** Share of merged pull requests merged in the last 90 days that came from first-time contributors. */
export function firstTimerMergedShare(
  pulls: readonly QualityPull[],
  now: Date,
  windowDays = FIRST_TIMER_WINDOW_DAYS,
): number | null {
  const cutoff = now.getTime() - windowDays * DAY_MS;
  let merged = 0;
  let firstTimers = 0;
  for (const p of pulls) {
    if (!p.mergedAt) continue;
    const at = Date.parse(p.mergedAt);
    if (at < cutoff || at > now.getTime()) continue;
    merged += 1;
    if (FIRST_TIMER_ASSOCIATIONS.has(p.authorAssociation)) firstTimers += 1;
  }
  return merged === 0 ? null : firstTimers / merged;
}

/**
 * Repo quality, 0 to 100:
 * - reply speed (40): full points when the median first maintainer reply is within a day, zero at a week.
 *   No maintainer reply in the sample scores zero.
 * - first-timer merges (30): full points when a fifth of recent merged pull requests come from first-timers.
 * - recent release (30): full points for a release in the last 90 days, zero after a year. No release scores zero.
 */
export function scoreRepoQuality(raw: QualityRepoRaw, now: Date): QualityBreakdown {
  const replyHours = median(
    raw.issues.map((i) => firstMaintainerReplyHours(i)).filter((h): h is number => h !== null),
  );
  const replyPoints =
    replyHours === null ? 0 : 40 * clamp01(replyHours <= 24 ? 1 : 1 - (replyHours - 24) / (168 - 24));

  const share = firstTimerMergedShare(raw.mergedPulls, now);
  const firstTimerPoints = share === null ? 0 : 30 * clamp01(share / 0.2);

  const lastReleaseAt = raw.latestReleaseAt ? new Date(raw.latestReleaseAt) : null;
  let releasePoints = 0;
  if (lastReleaseAt) {
    const ageDays = (now.getTime() - lastReleaseAt.getTime()) / DAY_MS;
    releasePoints = 30 * clamp01(ageDays <= 90 ? 1 : 1 - (ageDays - 90) / (365 - 90));
  }

  return {
    replyPoints: round1(replyPoints),
    firstTimerPoints: round1(firstTimerPoints),
    releasePoints: round1(releasePoints),
    total: round1(replyPoints + firstTimerPoints + releasePoints),
    medianFirstReplyHours: replyHours === null ? null : round1(replyHours),
    firstTimerMergedShare: share === null ? null : Math.round(share * 1000) / 1000,
    lastReleaseAt,
  };
}
