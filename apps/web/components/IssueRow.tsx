import Link from "next/link";
import type { FeedRow } from "@/lib/feed";
import { DifficultyLadder } from "./DifficultyLadder";
import { RelativeTime } from "./RelativeTime";

/** One feed row. The whole title row is one link (stretched); the repo name stays a plain reference. */
export function IssueRow({ row, returnQuery }: { row: FeedRow; returnQuery: string }) {
  const href = `/issues/${row.id}${returnQuery ? `?from=${encodeURIComponent(returnQuery)}` : ""}`;
  return (
    <article className="relative border-b border-line py-4 last:border-b-0">
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0 flex-1">
          <p className="num font-mono text-sm text-muted">
            {row.fullName}#{row.number}
          </p>
          <h3 className="mt-1 text-lg font-medium leading-snug">
            <Link
              href={href}
              className="text-ink no-underline after:absolute after:inset-0 after:content-['']"
            >
              {row.title}
            </Link>
          </h3>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
            {row.primaryLanguage ? <span>{row.primaryLanguage}</span> : null}
            {row.frameworks.slice(0, 2).map((f) => (
              <span key={f}>{f}</span>
            ))}
            {row.kinds.map((k) => (
              <span key={k} className="rounded-sm border border-line px-1.5 text-xs text-ink">
                {k}
              </span>
            ))}
            <span className="num">{row.stars.toLocaleString("en-GB")} stars</span>
            <span>
              updated <RelativeTime date={row.updatedAt} />
            </span>
            {row.comments > 0 ? (
              <span className="num">{row.comments === 1 ? "1 comment" : `${row.comments} comments`}</span>
            ) : null}
          </p>
        </div>
        <div className="md:shrink-0">
          <DifficultyLadder level={row.difficulty} size="sm" />
        </div>
      </div>
    </article>
  );
}
