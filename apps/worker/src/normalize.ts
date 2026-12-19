/** Lower-cases a label and turns spaces and underscores into dashes: "Good First_Issue" -> "good-first-issue". */
export function normalizeLabelKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-");
}

/** Maps raw label names to the distinct kinds they point at. Unknown labels are ignored. */
export function labelsToKinds(names: readonly string[], aliases: ReadonlyMap<string, string>): string[] {
  const kinds = new Set<string>();
  for (const name of names) {
    const kind = aliases.get(normalizeLabelKey(name));
    if (kind) kinds.add(kind);
  }
  return [...kinds].sort();
}

const HARD_KEYWORDS =
  /\b(race condition|concurren\w*|deadlock|refactor\w*|migrat\w*|architect\w*|memory leak|rewrite)\b/i;

export interface DifficultyInput {
  kinds: readonly string[];
  title: string;
  body: string;
  bodyLength: number;
}

/**
 * Difficulty v1, from labels and simple keyword rules only. Result is 1 (easiest) to 4.
 * Beginner-labelled issues start at 1, security and performance at 3, and hard keywords or
 * very long bodies push the level up.
 */
export function difficultyV1(input: DifficultyInput): number {
  let level = 2;
  if (input.kinds.includes("beginner")) level = 1;
  if (input.kinds.includes("security") || input.kinds.includes("performance")) level = Math.max(level, 3);
  if (HARD_KEYWORDS.test(`${input.title}\n${input.body}`)) level += 1;
  if (input.bodyLength > 3000) level += 1;
  return Math.min(4, Math.max(1, level));
}
