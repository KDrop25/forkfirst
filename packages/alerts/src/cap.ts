/** Default number of alerts one issue may produce across all users. */
export const ALERT_CAP_DEFAULT = 25;

export interface CapCandidate {
  userId: string;
  timezone: string;
  matchScore: number;
}

/**
 * Picks at most `cap - alreadySent` candidates. Candidates are grouped by time zone, each group is
 * ordered by match score (best first), and the groups are visited round-robin, best group first.
 * That spreads the cap across regions instead of filling it with one time zone.
 */
export function selectWithCap<T extends CapCandidate>(
  candidates: readonly T[],
  cap: number,
  alreadySent: number,
): T[] {
  const room = Math.max(0, cap - alreadySent);
  if (room === 0 || candidates.length === 0) return [];

  const ordered = [...candidates].sort(
    (a, b) => b.matchScore - a.matchScore || a.userId.localeCompare(b.userId),
  );
  const groups = new Map<string, T[]>();
  for (const c of ordered) {
    const g = groups.get(c.timezone);
    if (g) g.push(c);
    else groups.set(c.timezone, [c]);
  }
  const queues = [...groups.values()].sort((a, b) => (b[0]?.matchScore ?? 0) - (a[0]?.matchScore ?? 0));

  const out: T[] = [];
  while (out.length < room && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      if (out.length >= room) break;
      const next = q.shift();
      if (next) out.push(next);
    }
  }
  return out;
}
