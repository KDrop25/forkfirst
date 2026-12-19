import { retireReason } from "@forkfirst/github";
import { describe, expect, it } from "vitest";
import { RequestPacer } from "./pacer.js";
import { scoreIssueV1 } from "./score.js";

const now = new Date("2026-12-19T12:00:00Z");
const day = 86_400_000;

describe("scoreIssueV1", () => {
  const fresh = {
    updatedAt: now,
    pushedAt: now,
    body: "",
    bodyLength: 0,
    comments: 0,
  };

  it("gives full freshness and activity points for an issue updated and repo pushed now", () => {
    const s = scoreIssueV1(fresh, now);
    expect(s.freshness).toBe(30);
    expect(s.repoActivity).toBe(20);
    expect(s.crowding).toBe(20);
    expect(s.clarity).toBe(0);
    expect(s.total).toBe(70);
  });

  it("decays freshness to zero after two weeks", () => {
    expect(scoreIssueV1({ ...fresh, updatedAt: new Date(now.getTime() - 14 * day) }, now).freshness).toBe(0);
    expect(scoreIssueV1({ ...fresh, updatedAt: new Date(now.getTime() - 7 * day) }, now).freshness).toBe(15);
  });

  it("decays repo activity to zero after 30 days and to zero when never pushed", () => {
    expect(scoreIssueV1({ ...fresh, pushedAt: new Date(now.getTime() - 30 * day) }, now).repoActivity).toBe(
      0,
    );
    expect(scoreIssueV1({ ...fresh, pushedAt: null }, now).repoActivity).toBe(0);
  });

  it("rewards clarity: length up to 500 chars, a checklist and a code block", () => {
    const body = `Steps:\n- [ ] reproduce\n\n\`\`\`\ncode\n\`\`\`\n${"x".repeat(500)}`;
    const s = scoreIssueV1({ ...fresh, body, bodyLength: 500 }, now);
    expect(s.clarity).toBe(30);
    expect(scoreIssueV1({ ...fresh, body: "x".repeat(250), bodyLength: 250 }, now).clarity).toBe(10);
  });

  it("penalises crowding: zero points at eight comments or more", () => {
    expect(scoreIssueV1({ ...fresh, comments: 4 }, now).crowding).toBe(10);
    expect(scoreIssueV1({ ...fresh, comments: 8 }, now).crowding).toBe(0);
    expect(scoreIssueV1({ ...fresh, comments: 40 }, now).crowding).toBe(0);
  });

  it("keeps the total between 0 and 100", () => {
    const s = scoreIssueV1({ ...fresh, body: `- [x] a\n\`\`\`\n${"x".repeat(900)}`, bodyLength: 900 }, now);
    expect(s.total).toBe(100);
  });
});

describe("RequestPacer", () => {
  it("spaces requests by the minimum interval and pauses for a window", async () => {
    let t = 1_000;
    const slept: number[] = [];
    const pacer = new RequestPacer(
      2_500,
      () => t,
      async (ms) => {
        slept.push(ms);
        t += ms;
      },
    );
    await pacer.wait();
    await pacer.wait();
    expect(slept).toEqual([2_500]);

    pacer.pauseFor(10_000);
    expect(pacer.isPaused()).toBe(true);
    t += 10_000;
    expect(pacer.isPaused()).toBe(false);
  });

  it("pauses until the reset time when remaining quota is nearly empty", () => {
    const t = 1_000_000;
    const pacer = new RequestPacer(2_500, () => t);
    pacer.observe({ "x-ratelimit-remaining": "1", "x-ratelimit-reset": String(Math.floor(t / 1000) + 60) });
    expect(pacer.isPaused()).toBe(true);
  });
});

describe("retireReason", () => {
  const live = { nodeId: "n", state: "OPEN", locked: false, assigneeCount: 0, openLinkedPrCount: 0 };

  it("keeps an open, unassigned, unlocked issue with no linked PR active", () => {
    expect(retireReason(live)).toBeNull();
  });

  it("retires closed, assigned, locked and linked-PR issues with a reason", () => {
    expect(retireReason({ ...live, state: "CLOSED" })).toBe("closed");
    expect(retireReason({ ...live, assigneeCount: 1 })).toBe("assigned");
    expect(retireReason({ ...live, locked: true })).toBe("locked");
    expect(retireReason({ ...live, openLinkedPrCount: 2 })).toBe("linked-pr");
  });
});
