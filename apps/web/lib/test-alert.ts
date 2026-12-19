import { buildLinks, type IssueView, sendOne, type Transports } from "@forkfirst/alerts";
import { alertChannels, type Db, savedFilters } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { siteUrl } from "./env";

export type TestOutcome = "sent" | "failed" | "not_set_up" | "not_confirmed" | "paused";

export interface TestResult {
  channel: string;
  outcome: TestOutcome;
  reason?: string;
}

const SAMPLE: IssueView = {
  id: 0,
  title: "Sample issue: this is what a ForkFirst alert looks like",
  url: "https://github.com/",
  fullName: "forkfirst/sample",
  number: 1,
  kinds: ["docs"],
  difficulty: 1,
  primaryLanguage: "TypeScript",
  languages: ["TypeScript"],
  frameworks: [],
  stars: 0,
  score: 0,
  createdAt: new Date(),
};

/**
 * Sends one sample alert per channel named in the filter, to confirmed channels only.
 * Unconfirmed and paused channels are reported and skipped, never sent to.
 */
export async function sendTestAlertFor(opts: {
  db: Db;
  transports: Transports;
  userId: string;
  filterId: number;
  linkSecret: string;
  now?: Date;
}): Promise<TestResult[] | null> {
  const { db, transports, userId } = opts;
  const now = opts.now ?? new Date();
  const [filter] = await db
    .select()
    .from(savedFilters)
    .where(and(eq(savedFilters.id, opts.filterId), eq(savedFilters.userId, userId)));
  if (!filter) return null;

  const results: TestResult[] = [];
  for (const kind of filter.channels) {
    const rows = await db
      .select()
      .from(alertChannels)
      .where(and(eq(alertChannels.userId, userId), eq(alertChannels.kind, kind)));
    const confirmed = rows.filter((r) => r.confirmedAt !== null);
    const usable = confirmed.filter((r) => !r.pausedUntil || r.pausedUntil.getTime() <= now.getTime());
    if (rows.length === 0) {
      results.push({ channel: kind, outcome: "not_set_up" });
      continue;
    }
    if (usable.length === 0) {
      results.push({ channel: kind, outcome: confirmed.length === 0 ? "not_confirmed" : "paused" });
      continue;
    }
    for (const channel of usable) {
      const links = buildLinks({
        siteUrl: siteUrl(),
        secret: opts.linkSecret,
        userId,
        channelId: channel.id,
        nowSeconds: Math.floor(now.getTime() / 1000),
      });
      const r = await sendOne(transports, channel, [SAMPLE], links, `Test: ${filter.name}`);
      results.push(
        r.ok ? { channel: kind, outcome: "sent" } : { channel: kind, outcome: "failed", reason: r.reason },
      );
    }
  }
  return results;
}
