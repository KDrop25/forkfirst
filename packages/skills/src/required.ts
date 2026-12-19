import { findSkillBySpelling, type Skill } from "./catalogue.js";

/** Issue kinds (from label aliases) that map to an area skill. */
export const KIND_TO_AREA: Readonly<Record<string, string>> = {
  docs: "docs",
  tests: "testing",
  translation: "i18n",
  design: "design",
  security: "security",
  performance: "performance",
};

export const MAX_REQUIRED_SKILLS = 6;

/**
 * Skill slugs an issue needs, worked out from its repo and the issue's kinds. Languages come first (primary
 * language first), then up to two frameworks, then the area skill for each kind. Names the catalogue does not
 * know are dropped. Capped at six slugs.
 */
export function requiredSkillsFor(
  input: {
    primaryLanguage: string | null;
    languages: readonly string[];
    frameworkHints: readonly string[];
    kinds: readonly string[];
  },
  catalogue: readonly Skill[],
): string[] {
  const out: string[] = [];
  const add = (slug: string | null) => {
    if (slug && !out.includes(slug) && out.length < MAX_REQUIRED_SKILLS) out.push(slug);
  };
  const languages = [input.primaryLanguage, ...input.languages].filter((v): v is string => Boolean(v));
  for (const language of languages.slice(0, 3)) add(findSkillBySpelling(catalogue, language));
  for (const framework of input.frameworkHints.slice(0, 2)) add(findSkillBySpelling(catalogue, framework));
  for (const kind of input.kinds) {
    const area = KIND_TO_AREA[kind];
    if (area && catalogue.some((s) => s.slug === area)) add(area);
  }
  return out;
}
