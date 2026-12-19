import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, parseIssueUrl, plainExcerpt } from "./issues.js";

describe("issue URLs", () => {
  it("parses a GitHub issue URL into repo and number", () => {
    expect(parseIssueUrl("https://github.com/acme/widgets/issues/42")).toEqual({
      fullName: "acme/widgets",
      number: 42,
    });
    expect(parseIssueUrl("https://github.com/acme/widgets/issues/42/")).toEqual({
      fullName: "acme/widgets",
      number: 42,
    });
  });

  it.each([
    "http://github.com/acme/widgets/issues/42",
    "https://gitlab.com/acme/widgets/issues/42",
    "https://github.com/acme/widgets/pull/42",
    "https://github.com/acme/issues/42",
    "https://github.com/acme/widgets/issues/abc",
    "not a url",
  ])("rejects %s", (url) => {
    expect(parseIssueUrl(url)).toBeNull();
  });
});

describe("excerpts", () => {
  it("keeps newlines and tabs, drops other control characters, and caps at 600 characters", () => {
    const out = plainExcerpt(`line one\nline\ttwo\u0007\u001b${"a".repeat(700)}`);
    expect(out.startsWith("line one\nline\ttwo")).toBe(true);
    expect([...out].some((ch) => ch.charCodeAt(0) === 27 || ch.charCodeAt(0) === 7)).toBe(false);
    expect(out.length).toBe(600);
  });
});

describe("cursors", () => {
  it("round-trips a sort key and id", () => {
    expect(decodeCursor(encodeCursor(42.5, 7))).toEqual({ k: 42.5, i: 7 });
    expect(decodeCursor(encodeCursor("2026-01-01T00:00:00.000Z", 9))).toEqual({
      k: "2026-01-01T00:00:00.000Z",
      i: 9,
    });
  });

  it("rejects garbage", () => {
    expect(decodeCursor("!!!")).toBeNull();
    expect(decodeCursor(Buffer.from('{"k":true}').toString("base64url"))).toBeNull();
  });
});
