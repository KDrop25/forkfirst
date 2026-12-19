import { type DeliveryMode, parseHhmm } from "@forkfirst/alerts";
import type { FilterCriteria } from "@forkfirst/db";
import { criteriaFromForm } from "@/lib/criteria";

export const CHANNEL_KINDS = ["email", "telegram", "push"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export interface FilterInput {
  name: string;
  criteria: FilterCriteria;
  mode: DeliveryMode;
  dailyHour: number;
  quietEnabled: boolean;
  quietFrom: string;
  quietTo: string;
  timezone: string;
  channels: ChannelKind[];
}

/** Shown next to each field when a save is refused. Keys match the form field names. */
export const FILTER_ERROR_TEXT: Record<string, string> = {
  name: "Give the filter a name, for example TypeScript bugs.",
  timezone: "Choose a time zone, for example Europe/London.",
  dailyHour: "Choose an hour between 0 and 23.",
  quiet: "Quiet hours need times such as 22:00 and 08:00.",
  channels: "Pick at least one channel that is set up.",
};

export type FilterParse = { ok: true; value: FilterInput } | { ok: false; errors: Record<string, string> };

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Parses the saved-filter form. Every error is keyed by field name so the form can point at it. */
export function parseFilterForm(form: FormData): FilterParse {
  const errors: Record<string, string> = {};
  const name = String(form.get("name") ?? "").trim();
  if (!name) errors.name = "Give the filter a name, for example Docs in TypeScript.";
  if (name.length > 80) errors.name = "Keep the name under 80 characters.";

  const modeRaw = String(form.get("mode") ?? "instant");
  const mode: DeliveryMode = modeRaw === "hourly" || modeRaw === "daily" ? modeRaw : "instant";

  const dailyHour = Number(form.get("dailyHour") ?? 9);
  const quietEnabled = form.get("quietEnabled") === "on";
  const quietFrom = String(form.get("quietFrom") ?? "22:00");
  const quietTo = String(form.get("quietTo") ?? "08:00");
  const timezone = String(form.get("timezone") ?? "UTC").trim() || "UTC";
  if (!validTimezone(timezone)) errors.timezone = "Choose a time zone, for example Europe/London.";
  if (!Number.isInteger(dailyHour) || dailyHour < 0 || dailyHour > 23)
    errors.dailyHour = "Choose an hour between 0 and 23.";
  if (quietEnabled) {
    try {
      parseHhmm(quietFrom);
      parseHhmm(quietTo);
    } catch {
      errors.quiet = "Quiet hours need times such as 22:00 and 08:00.";
    }
  }

  const channels = form
    .getAll("channels")
    .map(String)
    .filter((c): c is ChannelKind => (CHANNEL_KINDS as readonly string[]).includes(c));
  if (channels.length === 0) errors.channels = "Pick at least one channel.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      criteria: criteriaFromForm(form),
      mode,
      dailyHour,
      quietEnabled,
      quietFrom,
      quietTo,
      timezone,
      channels: [...new Set(channels)],
    },
  };
}
