import { describe, expect, it } from "vitest";
import { ALERT_CAP_DEFAULT, selectWithCap } from "./cap.js";
import { type IssueView, matchesCriteria } from "./criteria.js";
import { type PlanInput, type PlannerChannel, type PlannerFilter, planAlerts } from "./planner.js";
import { dueAt, inQuietHours, localMinutes, parseHhmm } from "./schedule.js";

const NOW = new Date("2026-06-10T12:00:00Z");
const BEFORE = new Date("2026-06-01T00:00:00Z");
const NO_QUIET = { enabled: false, from: "22:00", to: "08:00" };

function issue(over: Partial<IssueView> = {}): IssueView {
  return {
    id: 1,
    title: "Fix typo",
    url: "https://github.com/acme/app/issues/1",
    fullName: "acme/app",
    number: 1,
    kinds: ["docs"],
    difficulty: 1,
    primaryLanguage: "TypeScript",
    languages: ["TypeScript", "Go"],
    frameworks: ["react"],
    stars: 500,
    score: 70,
    createdAt: new Date("2026-06-10T11:00:00Z"),
    ...over,
  };
}

const EMPTY = { languages: [], frameworks: [], kinds: [], difficulties: [], minStars: 0, minScore: 0 };

function filter(over: Partial<PlannerFilter> = {}): PlannerFilter {
  return {
    id: 1,
    userId: "u1",
    createdAt: BEFORE,
    criteria: EMPTY,
    mode: "instant",
    dailyHour: 9,
    quiet: NO_QUIET,
    timezone: "UTC",
    channels: ["email"],
    active: true,
    ...over,
  };
}

function channel(over: Partial<PlannerChannel> = {}): PlannerChannel {
  return { id: 10, userId: "u1", kind: "email", confirmed: true, pausedUntil: null, ...over };
}

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    issues: [issue()],
    filters: [filter()],
    channels: [channel()],
    sentPerIssue: new Map(),
    alreadySent: new Set(),
    now: NOW,
    cap: ALERT_CAP_DEFAULT,
    ...over,
  };
}

describe("matchesCriteria", () => {
  it("passes when every set criterion overlaps the issue", () => {
    expect(
      matchesCriteria(issue(), {
        ...EMPTY,
        languages: ["go"],
        kinds: ["Docs"],
        difficulties: [1, 2],
        minStars: 100,
        minScore: 60,
      }),
    ).toBe(true);
  });
  it("fails on each criterion independently", () => {
    expect(matchesCriteria(issue(), { ...EMPTY, languages: ["rust"] })).toBe(false);
    expect(matchesCriteria(issue(), { ...EMPTY, frameworks: ["vue"] })).toBe(false);
    expect(matchesCriteria(issue(), { ...EMPTY, kinds: ["bug"] })).toBe(false);
    expect(matchesCriteria(issue(), { ...EMPTY, difficulties: [3] })).toBe(false);
    expect(matchesCriteria(issue(), { ...EMPTY, minStars: 1000 })).toBe(false);
    expect(matchesCriteria(issue(), { ...EMPTY, minScore: 80 })).toBe(false);
  });
  it("treats an empty list as any", () => {
    expect(matchesCriteria(issue(), EMPTY)).toBe(true);
  });
});

describe("selectWithCap", () => {
  it("never returns more than the cap minus what was already sent", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      userId: `u${i}`,
      timezone: "UTC",
      matchScore: 100 - i,
    }));
    expect(selectWithCap(many, 25, 0)).toHaveLength(25);
    expect(selectWithCap(many, 25, 20)).toHaveLength(5);
    expect(selectWithCap(many, 25, 25)).toHaveLength(0);
    expect(selectWithCap(many, 25, 30)).toHaveLength(0);
  });
  it("spreads the cap across time zones before filling one zone", () => {
    const asia = Array.from({ length: 30 }, (_, i) => ({
      userId: `a${i}`,
      timezone: "Asia/Tokyo",
      matchScore: 90 - i * 0.1,
    }));
    const eu = Array.from({ length: 3 }, (_, i) => ({
      userId: `e${i}`,
      timezone: "Europe/London",
      matchScore: 50 - i,
    }));
    const chosen = selectWithCap([...asia, ...eu], 6, 0);
    const london = chosen.filter((c) => c.timezone === "Europe/London");
    expect(chosen).toHaveLength(6);
    expect(london).toHaveLength(3);
  });
  it("picks the best match score first inside one zone", () => {
    const cands = [
      { userId: "low", timezone: "UTC", matchScore: 10 },
      { userId: "high", timezone: "UTC", matchScore: 90 },
    ];
    expect(selectWithCap(cands, 1, 0).map((c) => c.userId)).toEqual(["high"]);
  });
});

describe("planAlerts", () => {
  it("plans one alert for a matching confirmed channel", () => {
    const plan = planAlerts(input());
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ issueId: 1, userId: "u1", channel: "email", filterId: 1 });
  });

  it("never plans an email to an unconfirmed address", () => {
    const plan = planAlerts(input({ channels: [channel({ confirmed: false })] }));
    expect(plan).toEqual([]);
  });

  it("skips paused channels and channels that do not exist", () => {
    expect(
      planAlerts(input({ channels: [channel({ pausedUntil: new Date("2026-06-20T00:00:00Z") })] })),
    ).toEqual([]);
    expect(planAlerts(input({ channels: [] }))).toEqual([]);
    expect(
      planAlerts(input({ channels: [channel({ pausedUntil: new Date("2026-06-01T00:00:00Z") })] })),
    ).toHaveLength(1);
  });

  it("ignores issues created before the filter was saved", () => {
    const plan = planAlerts(input({ filters: [filter({ createdAt: new Date("2026-06-10T11:30:00Z") })] }));
    expect(plan).toEqual([]);
  });

  it("does not alert twice for the same issue, user and channel", () => {
    const plan = planAlerts(input({ alreadySent: new Set(["1:u1:email"]) }));
    expect(plan).toEqual([]);
  });

  it("sends one alert per user and channel even when two filters match", () => {
    const plan = planAlerts(input({ filters: [filter({ id: 1 }), filter({ id: 2 })] }));
    expect(plan).toHaveLength(1);
    expect(plan[0]?.filterId).toBe(1);
  });

  it("respects the per-issue cap of 25 across users", () => {
    const filters = Array.from({ length: 40 }, (_, i) => filter({ id: i + 1, userId: `u${i}` }));
    const channels = Array.from({ length: 40 }, (_, i) => channel({ id: i + 100, userId: `u${i}` }));
    const plan = planAlerts(input({ filters, channels }));
    expect(plan).toHaveLength(ALERT_CAP_DEFAULT);
  });

  it("counts alerts already stored against the cap", () => {
    const filters = Array.from({ length: 40 }, (_, i) => filter({ id: i + 1, userId: `u${i}` }));
    const channels = Array.from({ length: 40 }, (_, i) => channel({ id: i + 100, userId: `u${i}` }));
    const plan = planAlerts(input({ filters, channels, sentPerIssue: new Map([[1, 24]]) }));
    expect(plan).toHaveLength(1);
  });

  it("uses a repo's own cap for its issues and the default for the rest", () => {
    const filters = Array.from({ length: 40 }, (_, i) => filter({ id: i + 1, userId: `u${i}` }));
    const channels = Array.from({ length: 40 }, (_, i) => channel({ id: i + 100, userId: `u${i}` }));
    const issues = [issue({ id: 1 }), issue({ id: 2 })];
    const plan = planAlerts(input({ issues, filters, channels, issueCaps: new Map([[1, 3]]) }));
    expect(plan.filter((p) => p.issueId === 1)).toHaveLength(3);
    expect(plan.filter((p) => p.issueId === 2)).toHaveLength(ALERT_CAP_DEFAULT);
  });

  it("defers hourly delivery to the next hour", () => {
    const plan = planAlerts(input({ filters: [filter({ mode: "hourly" })] }));
    expect(plan[0]?.dueAt.toISOString()).toBe("2026-06-10T13:00:00.000Z");
  });
});

describe("schedule", () => {
  it("parses HH:MM and detects wrapped quiet hours", () => {
    expect(parseHhmm("08:30")).toBe(510);
    expect(() => parseHhmm("25:00")).toThrow();
    const quiet = { enabled: true, from: "22:00", to: "08:00" };
    expect(inQuietHours(new Date("2026-06-10T23:30:00Z"), quiet, "UTC")).toBe(true);
    expect(inQuietHours(new Date("2026-06-10T07:59:00Z"), quiet, "UTC")).toBe(true);
    expect(inQuietHours(new Date("2026-06-10T12:00:00Z"), quiet, "UTC")).toBe(false);
  });
  it("uses the user's time zone for quiet hours", () => {
    const quiet = { enabled: true, from: "22:00", to: "08:00" };
    // 23:30 in Tokyo (UTC+9) is 14:30 UTC
    expect(localMinutes(new Date("2026-06-10T14:30:00Z"), "Asia/Tokyo")).toBe(23 * 60 + 30);
    expect(inQuietHours(new Date("2026-06-10T14:30:00Z"), quiet, "Asia/Tokyo")).toBe(true);
  });
  it("pushes an instant alert in quiet hours to the end of the quiet window", () => {
    const due = dueAt(new Date("2026-06-10T23:00:00Z"), {
      mode: "instant",
      timezone: "UTC",
      dailyHour: 9,
      quiet: { enabled: true, from: "22:00", to: "08:00" },
    });
    expect(due.toISOString()).toBe("2026-06-11T08:00:00.000Z");
  });
  it("sends a daily digest at the chosen local hour", () => {
    const due = dueAt(new Date("2026-06-10T12:00:00Z"), {
      mode: "daily",
      timezone: "Europe/London",
      dailyHour: 9,
      quiet: NO_QUIET,
    });
    // London is UTC+1 in June, so 09:00 local is 08:00 UTC the next day
    expect(due.toISOString()).toBe("2026-06-11T08:00:00.000Z");
  });
});
