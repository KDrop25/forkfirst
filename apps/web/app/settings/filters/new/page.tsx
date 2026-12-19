import { Notice } from "@/components/Notice";
import { criteriaFromParams, EMPTY_CRITERIA } from "@/lib/criteria";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { createFilterAction } from "../actions";
import { channelAvailability } from "../availability";
import { FilterForm } from "../FilterForm";
import { FILTER_ERROR_TEXT } from "../parse";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function NewFilterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const userId = await requireUserId("/settings/filters/new");
  const sp = await searchParams;
  const { criteria } = criteriaFromParams(sp);
  const errorKeys = typeof sp.error === "string" ? sp.error.split(",") : [];
  const errors = Object.fromEntries(errorKeys.map((k) => [k, FILTER_ERROR_TEXT[k] ?? "Check this field."]));
  const available = await channelAvailability(appDb(), userId);
  const anyChannel = available.email || available.telegram || available.push;
  return (
    <div className="flex max-w-[680px] flex-col gap-6">
      <h1 className="text-2xl">New saved filter</h1>
      {!anyChannel ? (
        <Notice tone="info">
          Nothing can receive alerts yet. Set up a channel in Alerts, then come back to choose it.
        </Notice>
      ) : null}
      <FilterForm
        action={createFilterAction}
        available={available}
        errors={errors}
        submitLabel="Save filter"
        values={{
          name: "",
          criteria: { ...EMPTY_CRITERIA, ...criteria },
          mode: "instant",
          dailyHour: 9,
          quietEnabled: false,
          quietFrom: "22:00",
          quietTo: "08:00",
          timezone: "UTC",
          channels: available.email ? ["email"] : [],
        }}
      />
    </div>
  );
}
