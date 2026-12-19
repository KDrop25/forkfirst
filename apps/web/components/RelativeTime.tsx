/** Relative text for people, the absolute time for the title attribute and assistive tech. */
export function RelativeTime({ date }: { date: Date }) {
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [3600, "minute"],
    [86400, "hour"],
    [2592000, "day"],
    [31536000, "month"],
  ];
  let value = seconds;
  let unit: Intl.RelativeTimeFormatUnit = "second";
  let divisor = 1;
  for (const [limit, u] of units) {
    if (Math.abs(seconds) < limit) break;
    divisor = limit;
    unit = u;
  }
  value = Math.round(seconds / divisor);
  const text = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" }).format(-value, unit);
  return (
    // The text depends on the clock, so server and client can differ by a second. Suppress that one mismatch.
    <time dateTime={date.toISOString()} title={date.toUTCString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
