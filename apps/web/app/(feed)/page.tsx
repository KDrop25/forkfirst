import Link from "next/link";
import { ButtonLink } from "@/components/Button";
import { FilterSheet } from "@/components/FilterSheet";
import { FilterSidebar } from "@/components/FilterSidebar";
import { IssueRow } from "@/components/IssueRow";
import { criteriaFromParams, criteriaToQuery, FILTER_OPTIONS } from "@/lib/criteria";
import { appDb } from "@/lib/db";
import { countActiveIssues, queryFeed } from "@/lib/feed";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function FeedPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const { criteria, sort } = criteriaFromParams(sp);
  const cursor = typeof sp.cursor === "string" ? sp.cursor : undefined;
  const db = appDb();
  const [page, activeTotal, userId] = await Promise.all([
    queryFeed(db, criteria, sort, cursor),
    countActiveIssues(db),
    currentUserId(),
  ]);
  const query = criteriaToQuery(criteria, sort);
  const activeCount =
    criteria.languages.length +
    criteria.frameworks.length +
    criteria.kinds.length +
    criteria.difficulties.length +
    (criteria.minStars > 0 ? 1 : 0) +
    (criteria.minScore > 0 ? 1 : 0);
  const alertHref = userId
    ? `/settings/filters/new${query ? `?${query}` : ""}`
    : `/sign-in?callbackUrl=${encodeURIComponent(`/settings/filters/new${query ? `?${query}` : ""}`)}`;
  const moreHref = page.nextCursor
    ? `/?${new URLSearchParams({ ...flatten(sp), cursor: page.nextCursor })}`
    : null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl md:text-3xl">Open issues you can pick up today</h1>
        <p className="num text-sm text-muted" aria-live="polite">
          {activeTotal === 0
            ? "We are still indexing repositories. Check back in a few minutes."
            : `${page.total.toLocaleString("en-GB")} of ${activeTotal.toLocaleString("en-GB")} issues match`}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 lg:hidden">
        <FilterSheet criteria={criteria} sort={sort} options={FILTER_OPTIONS} activeCount={activeCount} />
        <ButtonLink href={alertHref} variant="secondary">
          Save as alert
        </ButtonLink>
      </div>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside aria-label="Filters" className="hidden lg:sticky lg:top-20 lg:block lg:self-start">
          <FilterSidebar criteria={criteria} sort={sort} options={FILTER_OPTIONS} />
          <div className="mt-6 hidden lg:block">
            <ButtonLink href={alertHref} variant="secondary">
              Save as alert
            </ButtonLink>
          </div>
        </aside>

        <section aria-labelledby="results-heading" className="min-w-0">
          <h2 id="results-heading" className="sr-only">
            Results
          </h2>
          {page.rows.length === 0 ? (
            <div className="rounded-lg border border-line p-6">
              <p className="font-medium">No open issues match these filters.</p>
              <p className="mt-1 text-sm text-muted">
                Clear a filter, or save this search to hear when one appears.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center rounded-md border border-line-strong px-4 text-sm no-underline md:min-h-9"
                >
                  Clear all filters
                </Link>
                <ButtonLink href={alertHref} variant="primary">
                  Save as alert to hear when one appears
                </ButtonLink>
              </div>
            </div>
          ) : (
            <ul className="border-t border-line">
              {page.rows.map((row) => (
                <li key={row.id}>
                  <IssueRow row={row} returnQuery={query} />
                </li>
              ))}
            </ul>
          )}
          {moreHref ? (
            <div className="mt-6">
              <Link
                href={moreHref}
                className="inline-flex min-h-11 items-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink no-underline hover:bg-surface md:min-h-9"
              >
                Load more issues
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function flatten(sp: SearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (k === "cursor" || v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(",") : v;
  }
  return out;
}
