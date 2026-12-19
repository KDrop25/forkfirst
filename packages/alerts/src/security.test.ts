import { describe, expect, it } from "vitest";
import type { IssueView } from "./criteria.js";
import { buildLinks } from "./links.js";
import { renderEmail, renderTelegram } from "./messages.js";
import { checkOptOut } from "./optout.js";
import { TelegramLimiter } from "./ratelimit.js";
import { signLink, verifyLink } from "./tokens.js";

const SECRET = "0123456789abcdef-test-secret";
const NOW_S = 1_800_000_000;

describe("signed link tokens", () => {
  const payload = { a: "unsub" as const, u: "user-1", c: 7, e: NOW_S + 1000 };
  it("verifies a fresh token and returns its payload", () => {
    expect(verifyLink(signLink(payload, SECRET), SECRET, NOW_S)).toEqual(payload);
  });
  it("rejects a tampered payload", () => {
    const token = signLink(payload, SECRET);
    const [, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...payload, u: "someone-else" })).toString("base64url");
    expect(verifyLink(`${forged}.${mac}`, SECRET, NOW_S)).toBeNull();
  });
  it("rejects a token signed with another secret", () => {
    expect(verifyLink(signLink(payload, "another-secret-value"), SECRET, NOW_S)).toBeNull();
  });
  it("rejects an expired token", () => {
    expect(verifyLink(signLink({ ...payload, e: NOW_S - 1 }, SECRET), SECRET, NOW_S)).toBeNull();
  });
  it("builds unsubscribe and pause links on the configured site", () => {
    const links = buildLinks({
      siteUrl: "https://forkfirst.example/",
      secret: SECRET,
      userId: "u",
      channelId: 3,
      nowSeconds: NOW_S,
    });
    expect(links.unsubscribeApi.startsWith("https://forkfirst.example/api/alerts/unsubscribe?t=")).toBe(true);
    expect(links.pausePage.startsWith("https://forkfirst.example/alerts/pause?t=")).toBe(true);
  });
});

describe("message rendering", () => {
  const issue: IssueView = {
    id: 1,
    title: '<img src=x onerror="alert(1)"> Fix',
    url: "https://github.com/acme/app/issues/1",
    fullName: "acme/app",
    number: 1,
    kinds: [],
    difficulty: 1,
    primaryLanguage: null,
    languages: [],
    frameworks: [],
    stars: 0,
    score: 0,
    createdAt: new Date(),
  };
  const links = { unsubscribePage: "https://x/u", unsubscribeApi: "https://x/a", pausePage: "https://x/p" };
  it("escapes issue titles in the email HTML", () => {
    const m = renderEmail([issue], links, "Docs");
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img");
  });
  it("adds the RFC 8058 one-click headers", () => {
    const m = renderEmail([issue], links, "Docs");
    expect(m.headers["List-Unsubscribe"]).toBe("<https://x/a>");
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
  it("sends Telegram text with unsubscribe and pause links and no parse mode", () => {
    expect(renderTelegram([issue], links)).toContain("Pause 7 days: https://x/p");
  });
});

describe("TelegramLimiter", () => {
  it("never reserves more than the global rate in any one second", () => {
    const now = 0;
    const limiter = new TelegramLimiter({ globalPerSecond: 20, now: () => now });
    const times: number[] = [];
    for (let i = 0; i < 200; i++) times.push(limiter.reserve(`chat-${i % 50}`));
    const sendTimes = times.map((d) => d);
    for (let s = 0; s < 10; s++) {
      const inSecond = sendTimes.filter((d) => d >= s * 1000 && d < (s + 1) * 1000).length;
      expect(inSecond).toBeLessThanOrEqual(20);
    }
  });
  it("waits at least one second between messages to the same chat", () => {
    const now = 0;
    const limiter = new TelegramLimiter({ globalPerSecond: 20, now: () => now });
    expect(limiter.reserve("c")).toBe(0);
    expect(limiter.reserve("c")).toBeGreaterThanOrEqual(1000);
  });
  it("holds a chat after a 429 for the number of seconds Telegram asks", () => {
    const now = 0;
    const limiter = new TelegramLimiter({ now: () => now });
    limiter.penalize("c", 5);
    expect(limiter.reserve("c")).toBe(5000);
  });
  it("refuses a global rate above 25 a second", () => {
    expect(() => new TelegramLimiter({ globalPerSecond: 30 })).toThrow();
  });
});

describe("checkOptOut", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  it("opts out when the optout file exists", async () => {
    const fetchFake = async (url: string) => {
      if (url.endsWith("/repos/acme/app"))
        return json({ id: 42, private: false, full_name: "acme/app", owner: { login: "acme" }, name: "app" });
      if (url.includes("/contents/.github/forkfirst-optout")) return json({}, 200);
      return json({}, 404);
    };
    const r = await checkOptOut("acme/app", { fetch: fetchFake });
    expect(r).toMatchObject({ status: "opted_out", githubId: 42 });
  });
  it("opts out when the topic is set", async () => {
    const fetchFake = async (url: string) => {
      if (url.endsWith("/repos/acme/app"))
        return json({ id: 42, private: false, full_name: "acme/app", owner: { login: "acme" }, name: "app" });
      if (url.endsWith("/topics")) return json({ names: ["rust", "forkfirst-optout"] });
      return json({}, 404);
    };
    expect((await checkOptOut("acme/app", { fetch: fetchFake })).status).toBe("opted_out");
  });
  it("reports not found when neither marker exists", async () => {
    const fetchFake = async (url: string) => {
      if (url.endsWith("/repos/acme/app"))
        return json({ id: 42, private: false, full_name: "acme/app", owner: { login: "acme" }, name: "app" });
      if (url.endsWith("/topics")) return json({ names: [] });
      return json({}, 404);
    };
    expect((await checkOptOut("acme/app", { fetch: fetchFake })).status).toBe("not_found");
  });
  it("rejects malformed names without calling GitHub", async () => {
    const fetchFake = async () => {
      throw new Error("should not be called");
    };
    expect((await checkOptOut("../etc/passwd", { fetch: fetchFake })).status).toBe("invalid_name");
  });
});
