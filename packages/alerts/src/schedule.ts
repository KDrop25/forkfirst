export type DeliveryMode = "instant" | "hourly" | "daily";

export interface QuietHours {
  enabled: boolean;
  /** "HH:MM" in the user's time zone. */
  from: string;
  to: string;
}

export interface Schedule {
  mode: DeliveryMode;
  timezone: string;
  dailyHour: number;
  quiet: QuietHours;
}

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;

/** Minutes since local midnight for an instant in a time zone. */
export function localMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

export function parseHhmm(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`invalid time ${value}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`invalid time ${value}`);
  return h * 60 + min;
}

export function inQuietHours(date: Date, quiet: QuietHours, timeZone: string): boolean {
  if (!quiet.enabled) return false;
  const from = parseHhmm(quiet.from);
  const to = parseHhmm(quiet.to);
  if (from === to) return false;
  const m = localMinutes(date, timeZone);
  // A window such as 22:00 to 08:00 wraps past midnight.
  return from < to ? m >= from && m < to : m >= from || m < to;
}

/** First instant at or after `date` that is outside quiet hours (minute resolution). */
export function quietEnd(date: Date, quiet: QuietHours, timeZone: string): Date {
  let t = date.getTime();
  for (let i = 0; i <= DAY_MINUTES; i++) {
    if (!inQuietHours(new Date(t), quiet, timeZone)) return new Date(t);
    t += MINUTE;
  }
  return date;
}

/** When an alert becomes due. Instant alerts are due now, digests at the next slot, both pushed past quiet hours. */
export function dueAt(now: Date, s: Schedule): Date {
  let due = now;
  if (s.mode === "hourly") {
    due = new Date(Math.floor(now.getTime() / (60 * MINUTE)) * (60 * MINUTE) + 60 * MINUTE);
  } else if (s.mode === "daily") {
    let t = now.getTime();
    let found = false;
    for (let i = 0; i <= 25 * 60 && !found; i++) {
      t += MINUTE;
      const d = new Date(t);
      if (localMinutes(d, s.timezone) === s.dailyHour * 60) found = true;
    }
    due = new Date(t);
  }
  return quietEnd(due, s.quiet, s.timezone);
}
