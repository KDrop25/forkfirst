import { describe, expect, it, vi } from "vitest";
import type { Logger } from "../context.js";
import { normalizeLabelKey } from "../normalize.js";
import { countLabelLines, hourlyArchiveUrls, newAccumulator, readLabelEvent } from "./gharchive.js";
import { suggestKind } from "./suggest.js";

const quietLog = () => {
  const warn = vi.fn<(msg: string, meta?: Record<string, unknown>) => void>();
  const log: Logger = { debug() {}, info() {}, warn, error() {} };
  return { log, warn };
};

const labeled = (name: string) =>
  JSON.stringify({
    type: "IssuesEvent",
    payload: { action: "labeled", label: { name }, issue: { number: 1 } },
  });

describe("hourlyArchiveUrls", () => {
  it("lists the last seven full days of hours, oldest first, excluding the current hour", () => {
    const urls = hourlyArchiveUrls(new Date("2026-12-19T10:30:00Z"), 7);
    expect(urls).toHaveLength(168);
    expect(urls[0]).toBe("https://data.gharchive.org/2026-12-12-10.json.gz");
    expect(urls.at(-1)).toBe("https://data.gharchive.org/2026-12-19-9.json.gz");
  });

  it("writes hours without padding and months and days with two digits", () => {
    const urls = hourlyArchiveUrls(new Date("2026-01-02T00:10:00Z"), 1);
    expect(urls).toContain("https://data.gharchive.org/2026-01-01-0.json.gz");
  });
});

describe("readLabelEvent", () => {
  it("counts only labelled issue events", () => {
    expect(readLabelEvent(JSON.parse(labeled("bug")))).toEqual({ kind: "label", name: "bug" });
    expect(readLabelEvent({ type: "IssuesEvent", payload: { action: "opened" } })).toEqual({ kind: "other" });
    expect(readLabelEvent({ type: "PushEvent", payload: {} })).toEqual({ kind: "other" });
  });

  it("reports missing fields instead of guessing", () => {
    expect(readLabelEvent({ payload: {} })).toEqual({ kind: "missing", fields: ["type"] });
    expect(readLabelEvent({ type: "IssuesEvent", payload: {} })).toEqual({
      kind: "missing",
      fields: ["payload.action"],
    });
    expect(readLabelEvent({ type: "IssuesEvent", payload: { action: "labeled", label: {} } })).toEqual({
      kind: "missing",
      fields: ["payload.label.name"],
    });
  });
});

describe("countLabelLines", () => {
  it("counts normalised label names across lines and skips blanks and malformed JSON", async () => {
    const acc = newAccumulator();
    const lines = [
      labeled("Good First_Issue"),
      labeled("good first issue"),
      labeled("bug"),
      "",
      "{not json",
      labeled("Bug"),
    ];
    await countLabelLines(lines, acc, quietLog().log, normalizeLabelKey);
    expect(acc.counts.get("good-first-issue")).toBe(2);
    expect(acc.counts.get("bug")).toBe(2);
    expect(acc.events).toBe(4);
    expect(acc.malformed).toBe(1);
  });

  it("warns once per missing field and skips the event", async () => {
    const acc = newAccumulator();
    const { log, warn } = quietLog();
    const lines = [
      JSON.stringify({ type: "IssuesEvent", payload: { action: "labeled", label: {} } }),
      JSON.stringify({ type: "IssuesEvent", payload: { action: "labeled", label: {} } }),
      labeled("docs"),
    ];
    await countLabelLines(lines, acc, log, normalizeLabelKey);
    expect(acc.counts.get("docs")).toBe(1);
    expect(acc.missingFields.get("payload.label.name")).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("gharchive payload field missing", { field: "payload.label.name" });
  });
});

describe("suggestKind", () => {
  it("suggests a kind for common spellings the seed aliases do not cover", () => {
    expect(suggestKind("good-first-task")).toBe("beginner");
    expect(suggestKind("needs-help")).toBe("help-wanted");
    expect(suggestKind("type-regression")).toBe("bug");
    expect(suggestKind("area-docs")).toBe("docs");
    expect(suggestKind("i18n-zh")).toBe("translation");
    expect(suggestKind("performance-regression")).toBe("performance");
  });

  it("returns null when no rule fits", () => {
    expect(suggestKind("wontfix")).toBeNull();
  });
});
