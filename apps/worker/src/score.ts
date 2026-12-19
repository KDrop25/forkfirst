export interface ScoreInput {
  updatedAt: Date;
  pushedAt: Date | null;
  body: string;
  bodyLength: number;
  comments: number;
}

export interface ScoreBreakdown {
  freshness: number;
  repoActivity: number;
  clarity: number;
  crowding: number;
  total: number;
}

const DAY_MS = 86_400_000;

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/**
 * Scoring v1, 0 to 100:
 * - freshness (30): full points when updated today, zero after two weeks
 * - repo activity (20): full points when pushed today, zero after 30 days
 * - clarity (30): body length (20), a checklist (5), a code block (5)
 * - crowding (20): fewer comments means less competition. Comment count is the proxy for
 *   "people asking to take it". Zero at eight or more comments.
 */
export function scoreIssueV1(input: ScoreInput, now: Date): ScoreBreakdown {
  const ageDays = (now.getTime() - input.updatedAt.getTime()) / DAY_MS;
  const freshness = 30 * clamp01(1 - ageDays / 14);

  const pushDays = input.pushedAt
    ? (now.getTime() - input.pushedAt.getTime()) / DAY_MS
    : Number.POSITIVE_INFINITY;
  const repoActivity = 20 * clamp01(1 - pushDays / 30);

  const lengthPoints = 20 * clamp01(input.bodyLength / 500);
  const checklist = /^\s*[-*]\s\[[ xX]\]/m.test(input.body) ? 5 : 0;
  const codeBlock = input.body.includes("```") ? 5 : 0;
  const clarity = lengthPoints + checklist + codeBlock;

  const crowding = 20 * clamp01(1 - input.comments / 8);

  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    freshness: round(freshness),
    repoActivity: round(repoActivity),
    clarity: round(clarity),
    crowding: round(crowding),
    total: round(freshness + repoActivity + clarity + crowding),
  };
}
