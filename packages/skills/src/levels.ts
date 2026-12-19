/** Self-rated and inferred levels. Shown with the difficulty ladder on the site. */
export const LEVELS = [
  { level: 1, label: "Learning" },
  { level: 2, label: "Comfortable" },
  { level: 3, label: "Strong" },
  { level: 4, label: "Expert" },
] as const;

export type Level = 1 | 2 | 3 | 4;
export type SkillSource = "form" | "github" | "quiz" | "resume" | "mcp";
export const SKILL_SOURCES: readonly SkillSource[] = ["form", "github", "quiz", "resume", "mcp"];

export function isLevel(value: unknown): value is Level {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

export function levelLabel(level: Level): string {
  return LEVELS[level - 1]?.label ?? "Learning";
}
