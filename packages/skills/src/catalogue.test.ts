import { describe, expect, it } from "vitest";
import { findSkillBySpelling, loadCatalogue, parseQuizFile, parseSkills } from "./catalogue.js";

describe("shipped catalogue", () => {
  const catalogue = loadCatalogue();

  it("loads every skill and quiz question without validation errors", () => {
    expect(catalogue.skills.length).toBeGreaterThanOrEqual(40);
    expect(catalogue.questions.length).toBeGreaterThanOrEqual(36);
  });

  it("has at least ten questions for every skill that has a quiz", () => {
    const bySkill = new Map<string, number>();
    for (const q of catalogue.questions) bySkill.set(q.skill, (bySkill.get(q.skill) ?? 0) + 1);
    for (const [, count] of bySkill) expect(count).toBeGreaterThanOrEqual(10);
  });

  it("maps spellings to canonical slugs", () => {
    expect(findSkillBySpelling(catalogue.skills, "TypeScript")).toBe("typescript");
    expect(findSkillBySpelling(catalogue.skills, "Node.js")).toBe("javascript");
    expect(findSkillBySpelling(catalogue.skills, "k8s")).toBe("kubernetes");
    expect(findSkillBySpelling(catalogue.skills, "Haskell")).toBeNull();
  });
});

describe("parseSkills", () => {
  it("rejects a duplicate slug", () => {
    const yml = `skills:
  - { slug: a, name: A, category: language, aliases: [] }
  - { slug: a, name: B, category: language, aliases: [] }`;
    expect(() => parseSkills(yml)).toThrow(/duplicate slug/);
  });

  it("rejects an alias that another skill already uses", () => {
    const yml = `skills:
  - { slug: a, name: A, category: language, aliases: ["shared"] }
  - { slug: b, name: B, category: tool, aliases: ["Shared"] }`;
    expect(() => parseSkills(yml)).toThrow(/also used by a/);
  });

  it("rejects an unknown category", () => {
    const yml = `skills:\n  - { slug: a, name: A, category: hobby, aliases: [] }`;
    expect(() => parseSkills(yml)).toThrow(/category must be one of/);
  });
});

describe("parseQuizFile", () => {
  const known = new Set(["git"]);
  const base = `skill: git
questions:
  - { id: g-1, difficulty: 1, prompt: "Q?", options: ["a", "b", "c", "d"], answer: 2 }`;

  it("accepts a valid question", () => {
    expect(parseQuizFile(base, known)).toHaveLength(1);
  });

  it("rejects an answer index outside 0 to 3", () => {
    expect(() => parseQuizFile(base.replace("answer: 2", "answer: 4"), known)).toThrow(/answer must be/);
  });

  it("rejects a question with three options", () => {
    expect(() => parseQuizFile(base.replace('"d"', ""), known)).toThrow(/exactly four/);
  });

  it("rejects a quiz for a skill that is not in the catalogue", () => {
    expect(() => parseQuizFile(base.replace("skill: git", "skill: cobol"), known)).toThrow(/unknown skill/);
  });
});

describe("requiredSkillsFor", () => {
  const catalogue = loadCatalogue().skills;
  it("maps the repo language, frameworks and issue kinds to slugs", async () => {
    const { requiredSkillsFor } = await import("./required.js");
    const out = requiredSkillsFor(
      { primaryLanguage: "TypeScript", languages: ["Go"], frameworkHints: ["react"], kinds: ["docs", "bug"] },
      catalogue,
    );
    expect(out).toEqual(["typescript", "go", "react", "docs"]);
  });

  it("drops names the catalogue does not know and caps the list", async () => {
    const { requiredSkillsFor, MAX_REQUIRED_SKILLS } = await import("./required.js");
    const out = requiredSkillsFor(
      {
        primaryLanguage: "Haskell",
        languages: ["Python", "Ruby", "Rust", "Swift", "Dart", "Elixir", "Kotlin"],
        frameworkHints: [],
        kinds: [],
      },
      catalogue,
    );
    expect(out).not.toContain("haskell");
    expect(out.length).toBeLessThanOrEqual(MAX_REQUIRED_SKILLS);
  });
});
