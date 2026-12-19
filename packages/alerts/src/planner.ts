import type { FilterCriteria } from "@forkfirst/db";
import { type CapCandidate, selectWithCap } from "./cap.js";
import { type IssueView, matchesCriteria } from "./criteria.js";
import { type DeliveryMode, dueAt, type QuietHours } from "./schedule.js";

export interface PlannerFilter {
  id: number;
  userId: string;
  createdAt: Date;
  criteria: FilterCriteria;
  mode: DeliveryMode;
  dailyHour: number;
  quiet: QuietHours;
  timezone: string;
  channels: string[];
  active: boolean;
}

export interface PlannerChannel {
  id: number;
  userId: string;
  kind: string;
  confirmed: boolean;
  pausedUntil: Date | null;
}

export interface PlanInput {
  issues: IssueView[];
  filters: PlannerFilter[];
  channels: PlannerChannel[];
  /** alerts_sent rows already stored per issue (sent or queued). */
  sentPerIssue: Map<number, number>;
  /** Keys `${issueId}:${userId}:${kind}` that were already stored. */
  alreadySent: Set<string>;
  now: Date;
  /** Default cap for every issue. */
  cap: number;
  /** Optional per-issue cap, for example the repo's own setting. Falls back to `cap`. */
  issueCaps?: ReadonlyMap<number, number>;
}

export interface PlannedAlert {
  issueId: number;
  userId: string;
  filterId: number;
  channel: string;
  channelId: number;
  dueAt: Date;
}

interface Candidate extends CapCandidate {
  issueId: number;
  filterId: number;
  channel: string;
  channelId: number;
  dueAt: Date;
}

/**
 * Decides which alerts to send. Pure: no I/O, so the matcher rules and the cap are unit-tested directly.
 * Only confirmed, unpaused channels are used. An issue reaches a user at most once per channel.
 */
export function planAlerts(input: PlanInput): PlannedAlert[] {
  const usable = (userId: string, kind: string): PlannerChannel | undefined =>
    input.channels.find(
      (c) =>
        c.userId === userId &&
        c.kind === kind &&
        c.confirmed &&
        (c.pausedUntil === null || c.pausedUntil.getTime() <= input.now.getTime()),
    );

  const byIssue = new Map<number, Candidate[]>();
  const activeFilters = input.filters.filter((f) => f.active).sort((a, b) => a.id - b.id);

  for (const issue of input.issues) {
    const perUserChannel = new Set<string>();
    for (const filter of activeFilters) {
      if (issue.createdAt.getTime() <= filter.createdAt.getTime()) continue;
      if (!matchesCriteria(issue, filter.criteria)) continue;
      for (const kind of filter.channels) {
        const key = `${filter.userId}:${kind}`;
        if (perUserChannel.has(key)) continue;
        if (input.alreadySent.has(`${issue.id}:${key}`)) continue;
        const channel = usable(filter.userId, kind);
        if (!channel) continue;
        perUserChannel.add(key);
        const list = byIssue.get(issue.id) ?? [];
        list.push({
          issueId: issue.id,
          userId: filter.userId,
          filterId: filter.id,
          channel: kind,
          channelId: channel.id,
          timezone: filter.timezone,
          matchScore: issue.score,
          dueAt: dueAt(input.now, {
            mode: filter.mode,
            timezone: filter.timezone,
            dailyHour: filter.dailyHour,
            quiet: filter.quiet,
          }),
        });
        byIssue.set(issue.id, list);
      }
    }
  }

  const planned: PlannedAlert[] = [];
  for (const [issueId, candidates] of byIssue) {
    const cap = input.issueCaps?.get(issueId) ?? input.cap;
    const chosen = selectWithCap(candidates, cap, input.sentPerIssue.get(issueId) ?? 0);
    for (const c of chosen) {
      planned.push({
        issueId,
        userId: c.userId,
        filterId: c.filterId,
        channel: c.channel,
        channelId: c.channelId,
        dueAt: c.dueAt,
      });
    }
  }
  return planned;
}
