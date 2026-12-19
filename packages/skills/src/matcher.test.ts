import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { type MatchableIssue, rankIssues } from "./matcher.js";

const catalogue = loadCatalogue().skills;

function issue(id: number, difficulty: number, requiredSkills: string[]): MatchableIssue {
  return {
    id,
    title: `issue ${id}`,
    url: `https://github.example.test/o/r/issues/${id}`,
    repo: "o/r",
    labels: [],
    difficulty,
    requiredSkills,
  };
}

describe("rankIssues", () => {
  const profile = [
    { slug: "typescript", level: 3 as const },
    { slug: "docker", level: 1 as const },
  ];

  it("keeps issues at or below the user's level as matches", () => {
    const [m] = rankIssues([issue(1, 2, ["typescript"])], profile, catalogue);
    expect(m).toMatchObject({ issueId: 1, stretch: false, why: "Matches TypeScript 3" });
  });

  it("marks an issue one level above the best match as a stretch", () => {
    const [m] = rankIssues([issue(2, 4, ["typescript"])], profile, catalogue);
    expect(m?.stretch).toBe(true);
    expect(m?.why).toContain("A stretch");
  });

  it("leaves out an issue two or more levels above the user", () => {
    expect(rankIssues([issue(3, 4, ["docker"])], profile, catalogue)).toEqual([]);
  });

  it("ignores issues with no skill in common with the profile", () => {
    expect(rankIssues([issue(4, 1, ["rust"])], profile, catalogue)).toEqual([]);
  });

  it("uses the best matched level, so a docker stretch does not hide a typescript match", () => {
    const [m] = rankIssues([issue(5, 3, ["docker", "typescript"])], profile, catalogue);
    expect(m?.stretch).toBe(false);
    expect(m?.matchedSkills.map((s) => s.slug)).toEqual(["typescript", "docker"]);
  });

  it("puts matches before stretches, then more matched skills first", () => {
    const out = rankIssues(
      [issue(10, 4, ["typescript"]), issue(11, 2, ["typescript"]), issue(12, 1, ["typescript", "docker"])],
      profile,
      catalogue,
    );
    expect(out.map((m) => m.issueId)).toEqual([12, 11, 10]);
  });

  it("caps the list at the limit", () => {
    const many = Array.from({ length: 40 }, (_, i) => issue(100 + i, 1, ["typescript"]));
    expect(rankIssues(many, profile, catalogue)).toHaveLength(25);
    expect(rankIssues(many, profile, catalogue, 3)).toHaveLength(3);
  });
});
