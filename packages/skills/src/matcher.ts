import type { Skill } from "./catalogue.js";
import type { Level } from "./levels.js";

export interface MatchableIssue {
  id: number;
  title: string;
  url: string;
  repo: string;
  labels: string[];
  /** Difficulty 1 to 4, from the difficulty rules. */
  difficulty: number;
  /** Catalogue slugs the issue needs. */
  requiredSkills: string[];
}

export interface ProfileSkill {
  slug: string;
  level: Level;
}

export interface IssueMatch {
  issueId: number;
  /** True when the issue is one level above the user's best matching level. */
  stretch: boolean;
  matchedSkills: Array<{ slug: string; level: Level }>;
  /** Plain sentence for the UI and the MCP tool, e.g. "Matches TypeScript 3, React 2". */
  why: string;
  issue: MatchableIssue;
}

export const MAX_MATCHES = 25;

/**
 * Ranks issues for one profile. Only confirmed skills reach this function.
 *
 * For each issue, the skills it needs that the user also has are matched. Let `best` be the highest user
 * level among those skills:
 *   - difficulty <= best      -> a match
 *   - difficulty == best + 1  -> a stretch (shown with a dashed rung)
 *   - difficulty >= best + 2  -> left out
 * Order: matches before stretches, then more matched skills, then the closest difficulty, then the issue
 * score is not used here (the caller can sort by it), so ties fall back to the issue id.
 */
export function rankIssues(
  issues: readonly MatchableIssue[],
  profile: readonly ProfileSkill[],
  catalogue: readonly Skill[],
  limit: number = MAX_MATCHES,
): IssueMatch[] {
  const levelOf = new Map(profile.map((p) => [p.slug, p.level] as const));
  const names = new Map(catalogue.map((s) => [s.slug, s.name] as const));
  const out: Array<IssueMatch & { _best: number; _count: number }> = [];

  for (const issue of issues) {
    const matchedSkills: Array<{ slug: string; level: Level }> = [];
    for (const slug of new Set(issue.requiredSkills)) {
      const level = levelOf.get(slug);
      if (level) matchedSkills.push({ slug, level });
    }
    if (matchedSkills.length === 0) continue;
    const best = Math.max(...matchedSkills.map((m) => m.level));
    if (issue.difficulty > best + 1) continue;
    const stretch = issue.difficulty === best + 1;
    matchedSkills.sort((a, b) => b.level - a.level || a.slug.localeCompare(b.slug));
    const why = `Matches ${matchedSkills.map((m) => `${names.get(m.slug) ?? m.slug} ${m.level}`).join(", ")}`;
    out.push({
      issueId: issue.id,
      stretch,
      matchedSkills,
      why: stretch ? `${why}. A stretch: one level above your best match.` : why,
      issue,
      _best: best,
      _count: matchedSkills.length,
    });
  }

  out.sort(
    (a, b) =>
      Number(a.stretch) - Number(b.stretch) ||
      b._count - a._count ||
      Math.abs(a.issue.difficulty - a._best) - Math.abs(b.issue.difficulty - b._best) ||
      a.issueId - b.issueId,
  );
  return out.slice(0, Math.max(0, limit)).map(({ _best: _b, _count: _c, ...m }) => m);
}
