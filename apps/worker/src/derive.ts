import { loadCatalogue, requiredSkillsFor } from "@forkfirst/skills";
import { defaultDifficultyRules, difficultyV2 } from "./difficulty/v2.js";

let catalogueCache: ReturnType<typeof loadCatalogue> | null = null;
export function skillCatalogue() {
  catalogueCache ??= loadCatalogue();
  return catalogueCache.skills;
}

export interface DeriveInput {
  kinds: readonly string[];
  title: string;
  /** Body text the rules can read. At ingest this is the full body; later it is the stored excerpt. */
  body: string;
  bodyLength: number;
  repo: {
    stars: number;
    primaryLanguage: string | null;
    languages: readonly string[];
    frameworkHints: readonly string[];
  };
}

/**
 * Difficulty and required skills for one issue. Ingest, label events and the backfill all call this, so the
 * three cannot drift apart.
 */
export function deriveIssueFields(input: DeriveInput): { difficulty: number; requiredSkills: string[] } {
  const difficulty = difficultyV2(
    {
      kinds: [...input.kinds],
      title: input.title,
      body: input.body,
      bodyLength: input.bodyLength,
      repoStars: input.repo.stars,
    },
    defaultDifficultyRules(),
  ).level;
  const requiredSkills = requiredSkillsFor(
    {
      primaryLanguage: input.repo.primaryLanguage,
      languages: [...input.repo.languages],
      frameworkHints: [...input.repo.frameworkHints],
      kinds: [...input.kinds],
    },
    skillCatalogue(),
  );
  return { difficulty, requiredSkills };
}
