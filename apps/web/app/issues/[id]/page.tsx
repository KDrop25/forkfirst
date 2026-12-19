import { issues, repos } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/Button";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { IssueRow } from "@/components/IssueRow";
import { RelativeTime } from "@/components/RelativeTime";
import { appDb } from "@/lib/db";
import { similarIssues } from "@/lib/similar";

export const dynamic = "force-dynamic";

const EXCERPT_CHARS = 600;

/** Issue text is plain text. Tags are stripped and the result is rendered as text, never as HTML. */
export function plainExcerpt(body: string): string {
  return body
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXCERPT_CHARS);
}

export default async function IssuePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: rawId } = await params;
  const sp = await searchParams;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const [row] = await appDb()
    .select({
      id: issues.id,
      number: issues.number,
      title: issues.title,
      url: issues.url,
      bodyExcerpt: issues.bodyExcerpt,
      kinds: issues.kinds,
      difficulty: issues.difficulty,
      score: issues.score,
      comments: issues.comments,
      updatedAt: issues.updatedAt,
      createdAt: issues.createdAt,
      active: issues.active,
      mentorAvailable: issues.mentorAvailable,
      fullName: repos.fullName,
      primaryLanguage: repos.primaryLanguage,
      frameworks: repos.frameworkHints,
      stars: repos.stars,
      optedOut: repos.optedOut,
      qualityScore: repos.qualityScore,
    })
    .from(issues)
    .innerJoin(repos, eq(repos.id, issues.repoId))
    .where(eq(issues.id, id));

  // Closed, removed and opted-out issues look the same as unknown ones.
  if (!row?.active || row.optedOut) notFound();

  const similar = await similarIssues(appDb(), { id, title: row.title });

  const from = typeof sp.from === "string" ? sp.from : "";
  const backHref = from ? `/?${from}` : "/";
  const excerpt = plainExcerpt(row.bodyExcerpt);

  return (
    <article className="flex flex-col gap-8">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href={backHref} className="text-accent underline-offset-4 hover:underline">
          Back to issues
        </Link>
      </nav>

      <header className="flex flex-col gap-3">
        <p className="num font-mono text-sm text-muted">
          {row.fullName}#{row.number}
        </p>
        <h1 className="text-2xl md:text-3xl">{row.title}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <DifficultyLadder level={row.difficulty} />
          {row.mentorAvailable ? (
            <span className="inline-flex min-h-7 items-center rounded-sm border border-success px-2 text-sm font-medium text-success">
              Mentor available
            </span>
          ) : null}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <a
          href={row.url}
          rel="noopener noreferrer"
          target="_blank"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent no-underline md:min-h-9"
        >
          Open on GitHub <span className="sr-only">(opens GitHub in a new tab)</span>
        </a>
        <ButtonLink href="/settings/filters/new" variant="secondary">
          Save similar as alert
        </ButtonLink>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
        <div>
          <dt className="text-muted">Language</dt>
          <dd>{row.primaryLanguage ?? "Not detected"}</dd>
        </div>
        <div>
          <dt className="text-muted">Framework</dt>
          <dd>{row.frameworks[0] ?? "None detected"}</dd>
        </div>
        <div>
          <dt className="text-muted">Kind</dt>
          <dd>{row.kinds.join(", ") || "Other"}</dd>
        </div>
        <div>
          <dt className="text-muted">Stars</dt>
          <dd className="num">{row.stars.toLocaleString("en-GB")}</dd>
        </div>
        <div>
          <dt className="text-muted">
            <span title="Freshness, repo activity, issue clarity and crowding combined. Higher is better.">
              Score
            </span>
          </dt>
          <dd className="num">{Math.round(row.score)}</dd>
        </div>
        <div>
          <dt className="text-muted">
            <span title="How responsive the repo has been: time to a first maintainer reply, merged pull requests from first-time contributors, and a recent release. Higher is better.">
              Repo quality
            </span>
          </dt>
          <dd className="num">
            {row.qualityScore === null ? "Not measured yet" : `${Math.round(row.qualityScore)} of 100`}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Last activity</dt>
          <dd>
            <RelativeTime date={row.updatedAt} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Opened</dt>
          <dd>
            <RelativeTime date={row.createdAt} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Comments</dt>
          <dd className="num">{row.comments}</dd>
        </div>
      </dl>

      <section aria-labelledby="excerpt-heading" className="flex flex-col gap-2">
        <h2 id="excerpt-heading" className="text-lg">
          The issue
        </h2>
        <div className="rounded-md bg-surface p-4">
          <p className="text-xs text-muted">From GitHub. Read the full issue there.</p>
          <p className="mt-2 max-w-[68ch] whitespace-pre-line text-base">
            {excerpt || "This issue has no description."}
          </p>
        </div>
      </section>

      <section aria-labelledby="similar-heading" className="flex flex-col gap-3">
        <h2 id="similar-heading" className="text-lg">
          Similar issues
        </h2>
        {similar.length > 0 ? (
          <ul className="border-t border-line">
            {similar.map((s) => (
              <li key={s.id}>
                <IssueRow row={s} returnQuery="" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No similar open issues right now.</p>
        )}
      </section>
    </article>
  );
}
