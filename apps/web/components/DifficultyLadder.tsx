import { DIFFICULTY_LABELS } from "@/lib/criteria";

/**
 * The signature glyph: four rungs, filled up to the level. Always shown with the number and the word,
 * so the meaning never depends on colour or shape alone.
 */
export function DifficultyLadder({
  level,
  size = "md",
  labels = DIFFICULTY_LABELS,
}: {
  level: number;
  size?: "sm" | "md";
  /** Issue difficulty words by default; skill levels pass SKILL_LEVEL_LABELS. */
  labels?: Record<number, string>;
}) {
  const label = labels[level] ?? "Unknown";
  const h = size === "sm" ? 16 : 24;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      <svg
        width={size === "sm" ? 10 : 14}
        height={h}
        viewBox={`0 0 14 ${h}`}
        aria-hidden="true"
        focusable="false"
      >
        {[4, 3, 2, 1].map((rung, i) => {
          const y = i * (h / 4);
          const filled = rung <= level;
          return (
            <rect
              key={rung}
              x="0"
              y={y + 1}
              width="14"
              height={h / 4 - 2}
              rx="2"
              fill={filled ? "var(--c-ink)" : "none"}
              stroke="var(--c-ink)"
              strokeWidth="1.5"
            />
          );
        })}
      </svg>
      <span className="num font-medium">
        {level} · {label}
      </span>
    </span>
  );
}
