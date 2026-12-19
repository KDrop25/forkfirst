import type { FilterCriteria } from "@forkfirst/db";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { DIFFICULTY_LABELS, KIND_OPTIONS, STAR_STEPS } from "@/lib/criteria";
import { TimezoneInput } from "./TimezoneInput";

export interface FilterFormValues {
  name: string;
  criteria: FilterCriteria;
  mode: "instant" | "hourly" | "daily";
  dailyHour: number;
  quietEnabled: boolean;
  quietFrom: string;
  quietTo: string;
  timezone: string;
  channels: string[];
}

export interface ChannelAvailability {
  email: boolean;
  telegram: boolean;
  push: boolean;
}

const fieldClass = "flex flex-col gap-3";
const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** Saved-filter form. Plain HTML fields, so it works before any JavaScript runs. */
export function FilterForm({
  action,
  values,
  available,
  errors = {},
  submitLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  values: FilterFormValues;
  available: ChannelAvailability;
  errors?: Record<string, string>;
  submitLabel: string;
}) {
  const errorList = Object.entries(errors);
  return (
    <form action={action} className="flex flex-col gap-10" noValidate>
      {errorList.length > 0 ? (
        <div role="alert" tabIndex={-1} className="rounded-md border border-danger p-4 text-sm text-danger">
          <p className="font-medium">Fix these to save the filter:</p>
          <ul className="mt-2 list-disc pl-5">
            {errorList.map(([k, msg]) => (
              <li key={k}>
                <a href={`#${k}`} className="underline underline-offset-4">
                  {msg}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset className={fieldClass}>
        <legend className="mb-2 text-lg font-medium">Name</legend>
        <Field id="name" label="Filter name" error={errors.name}>
          <input
            id="name"
            name="name"
            defaultValue={values.name}
            maxLength={80}
            required
            aria-invalid={Boolean(errors.name)}
            className={inputClass}
          />
        </Field>
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="mb-2 text-lg font-medium">Criteria</legend>
        <Field id="languages" label="Languages" hint="Comma separated. Any of them matches.">
          <input
            id="languages"
            name="languages"
            defaultValue={values.criteria.languages.join(",")}
            className={inputClass}
          />
        </Field>
        <Field id="frameworks" label="Frameworks" hint="Comma separated.">
          <input
            id="frameworks"
            name="frameworks"
            defaultValue={values.criteria.frameworks.join(",")}
            className={inputClass}
          />
        </Field>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Kind</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {KIND_OPTIONS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="kinds"
                  value={k}
                  defaultChecked={values.criteria.kinds.includes(k)}
                  className="size-4 accent-accent"
                />
                {k}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Difficulty</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {[1, 2, 3, 4].map((d) => (
              <label key={d} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="difficulties"
                  value={d}
                  defaultChecked={values.criteria.difficulties.includes(d)}
                  className="size-4 accent-accent"
                />
                <span className="num">
                  {d} · {DIFFICULTY_LABELS[d]}
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="minStars" label="Minimum stars">
            <select
              id="minStars"
              name="minStars"
              defaultValue={String(values.criteria.minStars)}
              className={inputClass}
            >
              {STAR_STEPS.map((s) => (
                <option key={s} value={s}>
                  {s === 0 ? "Any" : s.toLocaleString("en-GB")}
                </option>
              ))}
            </select>
          </Field>
          <Field id="minScore" label="Minimum score" hint="0 to 100">
            <input
              id="minScore"
              name="minScore"
              type="number"
              min={0}
              max={100}
              step={5}
              defaultValue={values.criteria.minScore}
              className={inputClass}
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="mb-2 text-lg font-medium">Delivery</legend>
        {(
          [
            ["instant", "Instant", "Each issue as it appears"],
            ["hourly", "Hourly digest", "One message an hour, with everything new"],
            ["daily", "Daily digest", "One message a day at the hour you choose"],
          ] as const
        ).map(([value, label, help]) => (
          <label
            key={value}
            className="flex items-start gap-3 rounded-md border border-line-strong p-3 has-[:checked]:border-accent"
          >
            <input
              type="radio"
              name="mode"
              value={value}
              defaultChecked={values.mode === value}
              className="mt-1 size-4 accent-accent"
            />
            <span>
              <span className="block font-medium">{label}</span>
              <span className="block text-sm text-muted">{help}</span>
            </span>
          </label>
        ))}
        <Field
          id="dailyHour"
          label="Daily digest hour"
          hint="Only used for the daily digest, in your time zone."
        >
          <select
            id="dailyHour"
            name="dailyHour"
            defaultValue={String(values.dailyHour)}
            className={inputClass}
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </Field>
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="mb-2 text-lg font-medium">Quiet hours</legend>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            name="quietEnabled"
            defaultChecked={values.quietEnabled}
            className="size-4 accent-accent"
          />
          Hold alerts during quiet hours
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="quietFrom" label="From">
            <input
              id="quietFrom"
              name="quietFrom"
              type="time"
              defaultValue={values.quietFrom}
              className={inputClass}
            />
          </Field>
          <Field id="quietTo" label="To">
            <input
              id="quietTo"
              name="quietTo"
              type="time"
              defaultValue={values.quietTo}
              className={inputClass}
            />
          </Field>
        </div>
        <Field
          id="timezone"
          label="Time zone"
          hint="Alerts during quiet hours wait until they end."
          error={errors.timezone}
        >
          <TimezoneInput defaultValue={values.timezone} />
        </Field>
        {errors.quiet ? <p className="text-sm text-danger">{errors.quiet}</p> : null}
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="mb-2 text-lg font-medium">Channels</legend>
        {(
          [
            ["email", "Email", available.email, "Your confirmed account email"],
            ["telegram", "Telegram", available.telegram, "Connect the bot on the Alerts page"],
            [
              "push",
              "Browser notifications",
              available.push,
              "Turn on browser notifications on the Alerts page",
            ],
          ] as const
        ).map(([value, label, ok, help]) => (
          <label key={value} className="flex items-start gap-3">
            <input
              type="checkbox"
              name="channels"
              value={value}
              disabled={!ok}
              defaultChecked={values.channels.includes(value) && ok}
              className="mt-1 size-4 accent-accent disabled:opacity-40"
            />
            <span>
              <span className={`block font-medium ${ok ? "" : "text-muted"}`}>{label}</span>
              <span className="block text-sm text-muted">
                {ok ? (
                  help
                ) : (
                  <>
                    Not set up.{" "}
                    <a href="/settings/alerts" className="text-accent underline-offset-4 hover:underline">
                      Set up in Alerts
                    </a>
                  </>
                )}
              </span>
            </span>
          </label>
        ))}
        {errors.channels ? <p className="text-sm text-danger">{errors.channels}</p> : null}
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <Button>{submitLabel}</Button>
      </div>
    </form>
  );
}
