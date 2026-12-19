import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { matchResumeText, suggestedLevelFor } from "./resume.js";

const catalogue = loadCatalogue().skills;
const slugs = (text: string) => matchResumeText(text, catalogue).map((s) => s.slug);

// Made-up text only.
const RESUME = `Test Candidate
Built a TypeScript service with Node.js and React for a fictional shop.
Wrote Python scripts for data cleaning. Python 3 and pandas.
Maintained Docker images and a PostgreSQL database.
Some Go tooling for CI. Went to market with a small demo.
C++ game engine hobby project.`;

describe("matchResumeText", () => {
  it("finds the skills a made-up resume names, with counts", () => {
    const found = matchResumeText(RESUME, catalogue);
    const byslug = new Map(found.map((f) => [f.slug, f] as const));
    expect(byslug.get("typescript")?.mentions).toBe(1);
    expect(byslug.get("javascript")?.mentions).toBe(1);
    expect(byslug.get("python")?.mentions).toBe(2);
    expect(byslug.get("docker")?.mentions).toBe(1);
    expect(byslug.get("postgresql")?.mentions).toBe(1);
    expect(byslug.get("cpp")?.mentions).toBe(1);
    expect(byslug.get("react")?.mentions).toBe(1);
  });

  it("does not read the ordinary word 'go' as the Go language", () => {
    expect(slugs("We went to market and will go live next week.")).not.toContain("go");
  });

  it("does read a capitalised Go as the Go language", () => {
    expect(slugs("Some Go tooling for CI.")).toContain("go");
  });

  it("does not match a skill inside a longer word", () => {
    expect(slugs("I parsed JSON and used Javascripting-free helpers.")).not.toContain("javascript");
    expect(slugs("Designed the API with designers.")).not.toContain("design");
  });

  it("matches two-letter terms only as written in the catalogue", () => {
    expect(slugs("Wrote a js build")).not.toContain("javascript");
    expect(slugs("Wrote JS and TS code")).toEqual(expect.arrayContaining(["javascript", "typescript"]));
  });

  it("returns counts and slugs only, never the text", () => {
    const out = JSON.stringify(matchResumeText(RESUME, catalogue));
    expect(out).not.toContain("fictional shop");
    expect(out).not.toContain("Test Candidate");
    expect(out).not.toContain("pandas");
  });

  it("suggests level 1 for one mention, 2 for a few, 3 for many, never 4", () => {
    expect(suggestedLevelFor(1)).toBe(1);
    expect(suggestedLevelFor(3)).toBe(2);
    expect(suggestedLevelFor(9)).toBe(3);
    const many = "Python. ".repeat(12);
    expect(matchResumeText(many, catalogue).find((s) => s.slug === "python")?.suggestedLevel).toBe(3);
  });

  it("returns an empty list for text with no known skill", () => {
    expect(matchResumeText("Gardening, cooking and choir.", catalogue)).toEqual([]);
  });
});
