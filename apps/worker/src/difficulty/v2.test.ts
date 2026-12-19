import { readFileSync } from "node:fs";
import { LABEL_ALIASES } from "@forkfirst/db";
import { describe, expect, it } from "vitest";
import { normalizeLabelKey } from "../normalize.js";
import {
  countNamedThings,
  type DifficultyRules,
  defaultDifficultyRules,
  difficultyV2,
  loadDifficultyRules,
  parseDifficultyRules,
} from "./v2.js";

const rules = defaultDifficultyRules();
const aliases = new Map(LABEL_ALIASES.map((a) => [a.alias, a.kind]));
const kindsFor = (labels: string[]) => [
  ...new Set(labels.map((l) => aliases.get(normalizeLabelKey(l))).filter((k): k is string => !!k)),
];

const base = {
  kinds: [] as string[],
  title: "Tidy the output",
  body: "Small change",
  bodyLength: 12,
  repoStars: 0,
};

describe("config/difficulty-rules.json", () => {
  it("loads and validates with the shipped file", () => {
    expect(loadDifficultyRules().version).toBe(2);
  });

  it("rejects a file with a bad regular expression, an unknown field value or out-of-range levels", () => {
    const good = JSON.parse(JSON.stringify(rules)) as DifficultyRules;
    expect(() =>
      parseDifficultyRules({ ...good, keywords: [{ name: "x", pattern: "(", where: "any", weight: 1 }] }),
    ).toThrow(/not a valid regular expression/);
    expect(() =>
      parseDifficultyRules({ ...good, keywords: [{ name: "x", pattern: "a", where: "code", weight: 1 }] }),
    ).toThrow(/title, body or any/);
    expect(() => parseDifficultyRules({ ...good, max: 5 })).toThrow(/inside 1 to 4/);
    expect(() => parseDifficultyRules({ ...good, version: 1 })).toThrow(/version must be 2/);
  });
});

describe("difficultyV2 rules", () => {
  it("starts at the base level with no signals", () => {
    expect(difficultyV2(base, rules).level).toBe(2);
  });

  it("lowers the level for beginner labels and raises it for security kinds", () => {
    expect(difficultyV2({ ...base, kinds: kindsFor(["good first issue"]) }, rules).level).toBe(1);
    expect(difficultyV2({ ...base, kinds: kindsFor(["security"]) }, rules).level).toBe(3);
  });

  it("matches keywords in the title or body as configured", () => {
    const r = difficultyV2({ ...base, body: "This is a race condition in the cache" }, rules);
    expect(r.signals.map((s) => s.name)).toContain("keyword:concurrency");
    expect(r.level).toBe(3);
    expect(
      difficultyV2({ ...base, title: "Refactor the parser" }, rules).signals.map((s) => s.name),
    ).toContain("keyword:large-change");
  });

  it("adds a weight for each body length threshold reached", () => {
    const long = difficultyV2({ ...base, bodyLength: 4200, body: "x".repeat(4200) }, rules);
    expect(long.signals.filter((s) => s.name.startsWith("body-length"))).toHaveLength(2);
    expect(difficultyV2({ ...base, bodyLength: 900, body: "x" }, rules).signals).toEqual([]);
  });

  it("counts named files and components toward the named-things steps", () => {
    const body = "Touch `src/api/users.ts`, `lib/db.py` and docs/guide.md. Also `Button` and `Modal()`.";
    expect(countNamedThings("", body)).toBe(5);
    const r = difficultyV2({ ...base, body, bodyLength: body.length }, rules);
    expect(r.namedThings).toBe(5);
    expect(r.signals.map((s) => s.name)).toEqual(expect.arrayContaining(["named:2", "named:4"]));
  });

  it("adds weight for popular repos, a repo size proxy", () => {
    expect(difficultyV2({ ...base, repoStars: 150_000 }, rules).signals.map((s) => s.name)).toEqual([
      "stars:10000",
      "stars:100000",
    ]);
  });

  it("clamps to the configured range", () => {
    const hard = difficultyV2(
      {
        kinds: ["security", "performance"],
        title: "Refactor the race condition in the parser",
        body: "deadlock ".repeat(800),
        bodyLength: 9000,
        repoStars: 200_000,
      },
      rules,
    );
    expect(hard.level).toBe(4);
    const easy = difficultyV2({ ...base, kinds: ["beginner"], title: "typo", body: "typo" }, rules);
    expect(easy.level).toBe(1);
  });
});

describe("difficultyV2 on real public issues", () => {
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/issues.json", import.meta.url), "utf8")) as {
    issues: Array<{
      url: string;
      title: string;
      body: string;
      labels: string[];
      repoStars: number;
      expectedLevel: number;
    }>;
  };

  it("has a fixture set of at least 15 issues", () => {
    expect(fixture.issues.length).toBeGreaterThanOrEqual(15);
  });

  for (const issue of fixture.issues) {
    it(`rates ${issue.url} as ${issue.expectedLevel}`, () => {
      const result = difficultyV2(
        {
          kinds: kindsFor(issue.labels),
          title: issue.title,
          body: issue.body,
          bodyLength: issue.body.length,
          repoStars: issue.repoStars,
        },
        rules,
      );
      expect(result.level, JSON.stringify(result.signals)).toBe(issue.expectedLevel);
    });
  }
});
