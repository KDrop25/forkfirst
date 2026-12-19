import { describe, expect, it } from "vitest";
import { firstMaintainerReplyHours, firstTimerMergedShare, median, scoreRepoQuality } from "./score.js";

const now = new Date("2026-12-19T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

describe("median", () => {
  it("returns null for no values and the middle value for odd counts", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
  });

  it("averages the two middle values for even counts", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("firstMaintainerReplyHours", () => {
  const opened = now.getTime() - 10 * DAY;
  const issue = (comments: Array<{ createdAt: string; authorAssociation: string }>) => ({
    createdAt: iso(opened),
    comments,
  });

  it("measures from opening to the first comment by an owner, member or collaborator", () => {
    const h = firstMaintainerReplyHours(
      issue([
        { createdAt: iso(opened + 2 * HOUR), authorAssociation: "NONE" },
        { createdAt: iso(opened + 5 * HOUR), authorAssociation: "MEMBER" },
        { createdAt: iso(opened + 1 * DAY), authorAssociation: "OWNER" },
      ]),
    );
    expect(h).toBe(5);
  });

  it("returns null when no maintainer has replied", () => {
    expect(
      firstMaintainerReplyHours(issue([{ createdAt: iso(opened + HOUR), authorAssociation: "CONTRIBUTOR" }])),
    ).toBeNull();
  });
});

describe("firstTimerMergedShare", () => {
  const merged = (daysAgo: number, assoc: string) => ({
    mergedAt: iso(now.getTime() - daysAgo * DAY),
    authorAssociation: assoc,
  });

  it("is the share of merged pull requests in the last 90 days from first-time contributors", () => {
    const pulls = [
      merged(1, "FIRST_TIME_CONTRIBUTOR"),
      merged(2, "MEMBER"),
      merged(3, "FIRST_TIMER"),
      merged(4, "CONTRIBUTOR"),
    ];
    expect(firstTimerMergedShare(pulls, now)).toBe(0.5);
  });

  it("ignores merges older than 90 days, unmerged pull requests and returns null when none are left", () => {
    const pulls = [merged(120, "FIRST_TIMER"), { mergedAt: null, authorAssociation: "FIRST_TIMER" }];
    expect(firstTimerMergedShare(pulls, now)).toBeNull();
    expect(firstTimerMergedShare([...pulls, merged(89, "MEMBER")], now)).toBe(0);
  });
});

describe("scoreRepoQuality", () => {
  const fastReply = (openedDaysAgo: number) => ({
    createdAt: iso(now.getTime() - openedDaysAgo * DAY),
    comments: [
      { createdAt: iso(now.getTime() - openedDaysAgo * DAY + 2 * HOUR), authorAssociation: "OWNER" },
    ],
  });

  it("gives full reply points for a reply within a day", () => {
    const b = scoreRepoQuality(
      { latestReleaseAt: null, issues: [fastReply(1), fastReply(2)], mergedPulls: [] },
      now,
    );
    expect(b.replyPoints).toBe(40);
    expect(b.medianFirstReplyHours).toBe(2);
  });

  it("decays reply points to zero at a week and scores zero with no maintainer replies", () => {
    const slow = {
      latestReleaseAt: null,
      issues: [
        {
          createdAt: iso(now.getTime() - 10 * DAY),
          comments: [{ createdAt: iso(now.getTime() - 10 * DAY + 7 * DAY), authorAssociation: "MEMBER" }],
        },
      ],
      mergedPulls: [],
    };
    expect(scoreRepoQuality(slow, now).replyPoints).toBe(0);
    expect(scoreRepoQuality({ ...slow, issues: [] }, now).replyPoints).toBe(0);
  });

  it("gives full first-timer points at a fifth of merges and proportionally less below", () => {
    const pulls = (share: number) =>
      Array.from({ length: 10 }, (_, i) => ({
        mergedAt: iso(now.getTime() - DAY),
        authorAssociation: i < share * 10 ? "FIRST_TIME_CONTRIBUTOR" : "MEMBER",
      }));
    expect(
      scoreRepoQuality({ latestReleaseAt: null, issues: [], mergedPulls: pulls(0.2) }, now).firstTimerPoints,
    ).toBe(30);
    expect(
      scoreRepoQuality({ latestReleaseAt: null, issues: [], mergedPulls: pulls(0.1) }, now).firstTimerPoints,
    ).toBe(15);
  });

  it("gives full release points for a release within 90 days, decaying to zero after a year", () => {
    const at = (days: number) => ({
      latestReleaseAt: iso(now.getTime() - days * DAY),
      issues: [],
      mergedPulls: [],
    });
    expect(scoreRepoQuality(at(30), now).releasePoints).toBe(30);
    expect(scoreRepoQuality(at(365), now).releasePoints).toBe(0);
    expect(scoreRepoQuality(at(365 - 1), now).releasePoints).toBeGreaterThan(0);
    expect(scoreRepoQuality({ latestReleaseAt: null, issues: [], mergedPulls: [] }, now).releasePoints).toBe(
      0,
    );
  });

  it("adds the three components to a total out of 100", () => {
    const b = scoreRepoQuality(
      {
        latestReleaseAt: iso(now.getTime() - 5 * DAY),
        issues: [fastReply(1)],
        mergedPulls: [{ mergedAt: iso(now.getTime() - DAY), authorAssociation: "FIRST_TIMER" }],
      },
      now,
    );
    expect(b.total).toBe(100);
    expect(b.firstTimerMergedShare).toBe(1);
    expect(b.lastReleaseAt?.toISOString()).toBe(iso(now.getTime() - 5 * DAY));
  });
});
