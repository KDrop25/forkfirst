import { savedFilters } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { Button, ButtonLink } from "@/components/Button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { describeCriteria } from "@/lib/criteria";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { deleteFilterAction, toggleFilterAction } from "./actions";

export const dynamic = "force-dynamic";

const MODE_LABEL = { instant: "Instant", hourly: "Hourly digest", daily: "Daily digest" } as const;

export default async function FiltersPage() {
  const userId = await requireUserId("/settings/filters");
  const rows = await appDb()
    .select()
    .from(savedFilters)
    .where(eq(savedFilters.userId, userId))
    .orderBy(savedFilters.createdAt);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl">Saved filters</h1>
        <ButtonLink href="/settings/filters/new" variant="primary">
          New filter
        </ButtonLink>
      </header>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line p-6">
          <p className="font-medium">No saved filters yet.</p>
          <p className="mt-1 text-sm text-muted">
            Set filters on the{" "}
            <Link href="/" className="text-accent underline-offset-4 hover:underline">
              issues page
            </Link>{" "}
            and choose Save as alert.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((f) => (
            <li
              key={f.id}
              className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
            >
              <div className="min-w-0">
                <Link
                  href={`/settings/filters/${f.id}`}
                  className="font-medium text-ink underline-offset-4 hover:underline"
                >
                  {f.name}
                </Link>
                <p className="text-sm text-muted">{describeCriteria(f.criteria)}</p>
                <p className="text-sm text-muted">
                  {MODE_LABEL[f.deliveryMode as keyof typeof MODE_LABEL] ?? f.deliveryMode} ·{" "}
                  {f.channels.join(", ")}
                  {f.quietEnabled ? ` · quiet ${f.quietFrom} to ${f.quietTo}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <form action={toggleFilterAction.bind(null, f.id)}>
                  <Button variant="secondary">{f.active ? "Pause this filter" : "Resume this filter"}</Button>
                </form>
                <ConfirmDialog
                  triggerLabel={`Delete ${f.name}`}
                  title={`Delete "${f.name}"?`}
                  description="This removes the filter and stops its alerts. You can save a new one at any time."
                  confirmLabel="Delete filter"
                  action={deleteFilterAction.bind(null, f.id)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
