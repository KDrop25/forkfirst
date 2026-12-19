import type { FilterCriteria } from "@forkfirst/db";

/** The issue fields a saved filter can test. Built from issues joined to repos. */
export interface IssueView {
  id: number;
  title: string;
  url: string;
  fullName: string;
  number: number;
  kinds: string[];
  difficulty: number;
  primaryLanguage: string | null;
  languages: string[];
  frameworks: string[];
  stars: number;
  score: number;
  createdAt: Date;
}

const lower = (xs: readonly string[]): string[] => xs.map((x) => x.trim().toLowerCase()).filter(Boolean);

function overlaps(have: readonly string[], want: readonly string[]): boolean {
  if (want.length === 0) return true;
  const set = new Set(lower(have));
  return lower(want).some((w) => set.has(w));
}

/** Same rules the feed uses, so an alert matches exactly what the feed would show. */
export function matchesCriteria(issue: IssueView, c: FilterCriteria): boolean {
  const langs = [...issue.languages, ...(issue.primaryLanguage ? [issue.primaryLanguage] : [])];
  if (!overlaps(langs, c.languages)) return false;
  if (!overlaps(issue.frameworks, c.frameworks)) return false;
  if (!overlaps(issue.kinds, c.kinds)) return false;
  if (c.difficulties.length > 0 && !c.difficulties.includes(issue.difficulty)) return false;
  if (issue.stars < c.minStars) return false;
  if (issue.score < c.minScore) return false;
  return true;
}
