import { savedFilters } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/Button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { deleteFilterAction, sendTestAlertAction, updateFilterAction } from "../actions";
import { channelAvailability } from "../availability";
import { FilterForm } from "../FilterForm";
import { FILTER_ERROR_TEXT } from "../parse";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

const OUTCOME_TEXT: Record<string, string> = {
  sent: "Sent",
  failed: "Failed",
  not_set_up: "Not set up",
  not_confirmed: "Not confirmed. Confirm the address before alerts can go there.",
  paused: "Paused",
};

function describeTest(encoded: string): { channel: string; text: string }[] {
  if (encoded === "none") return [];
  return encoded.split(",").map((pair) => {
    const [channel = "?", outcome = "?"] = pair.split(":");
    return { channel, text: OUTCOME_TEXT[outcome] ?? outcome };
  });
}

export default async function EditFilterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const userId = await requireUserId("/settings/filters");
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const [f] = await appDb()
    .select()
    .from(savedFilters)
    .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)));
  if (!f) notFound();

  const available = await channelAvailability(appDb(), userId);
  const errorKeys = typeof sp.error === "string" ? sp.error.split(",") : [];
  const errors = Object.fromEntries(errorKeys.map((k) => [k, FILTER_ERROR_TEXT[k] ?? "Check this field."]));
  const tests = typeof sp.test === "string" ? describeTest(sp.test) : null;

  return (
    <div className="flex max-w-[680px] flex-col gap-8">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/settings/filters" className="text-accent underline-offset-4 hover:underline">
          Saved filters
        </Link>
      </nav>
      <h1 className="text-2xl">{f.name}</h1>
      {sp.saved === "1" ? <Notice tone="success">Filter saved.</Notice> : null}

      {tests ? (
        <section aria-labelledby="test-heading" className="flex flex-col gap-2">
          <h2 id="test-heading" className="text-lg">
            Test alert
          </h2>
          {tests.length === 0 ? (
            <p className="text-sm text-muted">No channels are on this filter.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {tests.map((t) => (
                <li key={t.channel}>
                  <span className="font-medium capitalize">{t.channel}</span>: {t.text}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <FilterForm
        action={updateFilterAction.bind(null, id)}
        available={available}
        errors={errors}
        submitLabel="Save filter"
        values={{
          name: f.name,
          criteria: f.criteria,
          mode: f.deliveryMode as "instant" | "hourly" | "daily",
          dailyHour: f.dailyHour,
          quietEnabled: f.quietEnabled,
          quietFrom: f.quietFrom,
          quietTo: f.quietTo,
          timezone: f.timezone,
          channels: f.channels,
        }}
      />

      <div className="flex flex-wrap gap-3 border-t border-line pt-6">
        <form action={sendTestAlertAction.bind(null, id)}>
          <Button variant="secondary">Send test alert</Button>
        </form>
        <ConfirmDialog
          triggerLabel="Delete this filter"
          title={`Delete "${f.name}"?`}
          description="This removes the filter and stops its alerts. You can save a new one at any time."
          confirmLabel="Delete filter"
          action={deleteFilterAction.bind(null, id)}
        />
      </div>
    </div>
  );
}
