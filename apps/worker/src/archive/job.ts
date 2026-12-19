import { labelAliases, labelAliasProposals } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import type { JobContext } from "../context.js";
import { normalizeLabelKey } from "../normalize.js";
import {
  countLabelLines,
  hourlyArchiveUrls,
  logMissingFields,
  newAccumulator,
  openHourlyFile,
} from "./gharchive.js";
import { suggestKind } from "./suggest.js";

export const ARCHIVE_DAYS = 7;
/** A label needs this many labelled issue events in the window before it is proposed. */
export const PROPOSAL_MIN_COUNT = 25;
export const PROPOSAL_MAX = 200;

export interface ArchiveSummary {
  hoursRead: number;
  hoursMissing: number;
  hoursFailed: number;
  events: number;
  malformed: number;
  labelsSeen: number;
  proposed: number;
}

/**
 * Weekly GH Archive pass. Downloads the hourly files for the last seven days, counts label names on
 * labelled issue events, and writes proposals for frequent labels that are not aliases yet. Proposals
 * stay pending until an admin accepts them. Nothing is enabled automatically.
 */
export async function gharchiveOnce(
  ctx: JobContext,
  opts: { days?: number; fetchImpl?: typeof fetch } = {},
): Promise<ArchiveSummary> {
  const days = opts.days ?? ARCHIVE_DAYS;
  const urls = hourlyArchiveUrls(ctx.now(), days);
  const windowEnd = new Date(Math.floor(ctx.now().getTime() / 3_600_000) * 3_600_000);
  const windowStart = new Date(windowEnd.getTime() - days * 24 * 3_600_000);
  const acc = newAccumulator();
  const summary: ArchiveSummary = {
    hoursRead: 0,
    hoursMissing: 0,
    hoursFailed: 0,
    events: 0,
    malformed: 0,
    labelsSeen: 0,
    proposed: 0,
  };

  for (const url of urls) {
    let lines: AsyncIterable<string> | null;
    try {
      lines = await openHourlyFile(url, opts.fetchImpl);
    } catch (err) {
      summary.hoursFailed += 1;
      ctx.log.warn("gharchive hour failed", { url, error: String(err) });
      continue;
    }
    if (!lines) {
      summary.hoursMissing += 1;
      continue;
    }
    try {
      await countLabelLines(lines, acc, ctx.log, normalizeLabelKey);
      summary.hoursRead += 1;
    } catch (err) {
      summary.hoursFailed += 1;
      ctx.log.warn("gharchive hour could not be read", { url, error: String(err) });
    }
  }
  logMissingFields(acc, ctx.log);
  summary.events = acc.events;
  summary.malformed = acc.malformed;
  summary.labelsSeen = acc.counts.size;

  // Only proposals are written. Labels that are already aliases are never proposed again.
  const known = new Set(
    (await ctx.db.select({ alias: labelAliases.alias }).from(labelAliases)).map((r) => r.alias),
  );
  const candidates = [...acc.counts.entries()]
    .filter(([label, n]) => n >= PROPOSAL_MIN_COUNT && !known.has(label))
    .sort((a, b) => b[1] - a[1])
    .slice(0, PROPOSAL_MAX);

  for (const [label, seenCount] of candidates) {
    await ctx.db
      .insert(labelAliasProposals)
      .values({ label, seenCount, suggestedKind: suggestKind(label), windowStart, windowEnd })
      .onConflictDoUpdate({
        target: labelAliasProposals.label,
        set: { seenCount, suggestedKind: suggestKind(label), windowStart, windowEnd },
        where: eq(labelAliasProposals.status, "pending"),
      });
  }
  summary.proposed = candidates.length;

  ctx.log.info("gharchive finished", { ...summary });
  return summary;
}
