import type { Skill } from "./catalogue.js";
import type { Level } from "./levels.js";

/** Longer texts are cut before matching. A resume rarely passes 60 000 characters. */
export const RESUME_MAX_CHARS = 200_000;
export const RESUME_MAX_RESULTS = 40;

export interface ResumeSkillSuggestion {
  slug: string;
  name: string;
  category: Skill["category"];
  /** Times any of the skill's terms appeared. Counts only; no text is returned. */
  mentions: number;
  /** Suggested level from mentions: 1 for one mention, 2 for 2 to 4, 3 for 5 or more. Never 4. */
  suggestedLevel: Level;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Letters, digits and the symbols that belong to names such as C++ and C#. */
const WORD_CHAR = "\\p{L}\\p{N}_+#";

/**
 * Terms of two characters or fewer (JS, TS, C, Go) match only when written exactly as in the catalogue,
 * so the word "go" in an ordinary sentence does not count as the Go language. Longer terms ignore case.
 */
function termPattern(term: string): RegExp {
  const caseSensitive = [...term].length <= 2;
  return new RegExp(
    `(?<![${WORD_CHAR}])${escapeRegExp(term)}(?![${WORD_CHAR}])`,
    caseSensitive ? "gu" : "giu",
  );
}

export function suggestedLevelFor(mentions: number): Level {
  if (mentions >= 5) return 3;
  if (mentions >= 2) return 2;
  return 1;
}

/**
 * Matches resume text against the catalogue. Returns skill slugs with counts only. The text itself is not
 * kept, and the result carries no snippets, so nothing from the resume can leak through this function.
 * Overlapping hits count once: "Python 3" is one mention even though "Python" and "Python 3" both match.
 */
export function matchResumeText(text: string, catalogue: readonly Skill[]): ResumeSkillSuggestion[] {
  const clipped = text.slice(0, RESUME_MAX_CHARS).replace(/\u00a0/g, " ");
  const results: ResumeSkillSuggestion[] = [];
  for (const skill of catalogue) {
    const spans: Array<[number, number]> = [];
    for (const term of new Set([skill.name, ...skill.aliases])) {
      for (const match of clipped.matchAll(termPattern(term))) {
        const start = match.index ?? 0;
        spans.push([start, start + match[0].length]);
      }
    }
    const mentions = mergedCount(spans);
    if (mentions === 0) continue;
    results.push({
      slug: skill.slug,
      name: skill.name,
      category: skill.category,
      mentions,
      suggestedLevel: suggestedLevelFor(mentions),
    });
  }
  return results
    .sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name))
    .slice(0, RESUME_MAX_RESULTS);
}

/** Number of separate spans once overlapping ones are merged. */
function mergedCount(spans: Array<[number, number]>): number {
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let count = 0;
  let end = -1;
  for (const [start, stop] of spans) {
    if (start >= end) {
      count += 1;
      end = stop;
    } else if (stop > end) {
      end = stop;
    }
  }
  return count;
}
