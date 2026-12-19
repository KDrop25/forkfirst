import { describe, expect, it } from "vitest";
import { difficultyV1, labelsToKinds, normalizeLabelKey } from "./normalize.js";

const aliases = new Map<string, string>([
  ["good-first-issue", "beginner"],
  ["easy", "beginner"],
  ["help-wanted", "help-wanted"],
  ["documentation", "docs"],
  ["bug", "bug"],
  ["security", "security"],
  ["performance", "performance"],
]);

describe("normalizeLabelKey", () => {
  it("lower-cases, trims and turns spaces and underscores into dashes", () => {
    expect(normalizeLabelKey("  Good First_Issue ")).toBe("good-first-issue");
    expect(normalizeLabelKey("help   wanted")).toBe("help-wanted");
    expect(normalizeLabelKey("good--first")).toBe("good-first");
  });
});

describe("labelsToKinds", () => {
  it("maps spellings to kinds and ignores unknown labels", () => {
    expect(labelsToKinds(["good first issue", "Help Wanted", "wontfix"], aliases)).toEqual([
      "beginner",
      "help-wanted",
    ]);
  });

  it("returns each kind once even when several labels map to it", () => {
    expect(labelsToKinds(["easy", "good-first-issue", "Good First Issue"], aliases)).toEqual(["beginner"]);
  });

  it("returns an empty list for no labels", () => {
    expect(labelsToKinds([], aliases)).toEqual([]);
  });
});

describe("difficultyV1", () => {
  const base = { title: "Fix typo", body: "Small change", bodyLength: 12 };

  it("rates beginner-labelled issues as 1", () => {
    expect(difficultyV1({ ...base, kinds: ["beginner"] })).toBe(1);
  });

  it("defaults to 2 with no signals", () => {
    expect(difficultyV1({ ...base, kinds: ["docs"] })).toBe(2);
  });

  it("rates security and performance work at least 3", () => {
    expect(difficultyV1({ ...base, kinds: ["security"] })).toBe(3);
    expect(difficultyV1({ ...base, kinds: ["performance"] })).toBe(3);
  });

  it("adds one level for hard keywords in the title or body", () => {
    expect(difficultyV1({ ...base, kinds: ["bug"], body: "There is a race condition" })).toBe(3);
    expect(difficultyV1({ ...base, kinds: ["bug"], title: "Refactor the parser" })).toBe(3);
  });

  it("adds one level for very long bodies and never exceeds 4", () => {
    expect(difficultyV1({ ...base, kinds: ["security"], bodyLength: 4000, body: "race condition" })).toBe(4);
    expect(difficultyV1({ ...base, kinds: ["security"], bodyLength: 4000, body: "x" })).toBe(4);
  });
});
