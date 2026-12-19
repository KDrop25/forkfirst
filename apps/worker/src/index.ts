import { runMatchJob, transportsFromEnv } from "@forkfirst/alerts";
import { createDb, runMigrations, seedReferenceData } from "@forkfirst/db";
import { createGitHubClient } from "@forkfirst/github";
import { createEventsQueue, EVENTS_QUEUE, type EventsJob } from "@forkfirst/github-app";
import { loadCatalogue, syncCatalogue } from "@forkfirst/skills";
import { Queue, Worker } from "bullmq";
import { gharchiveOnce } from "./archive/job.js";
import { connectionFromUrl, loadConfig } from "./config.js";
import { consoleLogger, type JobContext } from "./context.js";
import { applyGitHubEvent } from "./github-events.js";
import { RequestPacer } from "./pacer.js";
import { loadAliases, pollOnce } from "./poll.js";
import { qualityOnce } from "./quality/job.js";
import { recheckOnce } from "./recheck.js";

export const QUEUE_NAME = "forkfirst";
const POLL_EVERY_MS = 60_000;
const RECHECK_EVERY_MS = 20 * 60_000;
/** Safety-net matcher run. GitHub events also trigger a run straight after they are applied. */
const MATCH_EVERY_MS = 60_000;
const QUALITY_EVERY_MS = 6 * 60 * 60 * 1000;
const GHARCHIVE_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const config = loadConfig();
  const log = consoleLogger(config.logLevel);
  const { db, pool } = createDb(config.databaseUrl);
  await runMigrations(db);
  await seedReferenceData(db);
  await syncCatalogue(db, loadCatalogue());

  const ctx: JobContext = {
    github: createGitHubClient(config.githubToken),
    db,
    pacer: new RequestPacer(60_000 / config.searchRequestsPerMinute),
    log,
    now: () => new Date(),
  };

  const connection = connectionFromUrl(config.valkeyUrl);
  const queue = new Queue(QUEUE_NAME, { connection });
  await queue.upsertJobScheduler("poll", { every: POLL_EVERY_MS }, { name: "poll" });
  await queue.upsertJobScheduler("recheck", { every: RECHECK_EVERY_MS }, { name: "recheck" });
  await queue.upsertJobScheduler("quality", { every: QUALITY_EVERY_MS }, { name: "quality" });
  await queue.upsertJobScheduler("gharchive", { every: GHARCHIVE_EVERY_MS }, { name: "gharchive" });
  const transports = transportsFromEnv();
  const matchOptions = {
    db,
    transports,
    siteUrl: config.siteUrl,
    linkSecret: config.alertLinkSecret ?? "",
  };

  // GitHub events (from the webhook) and the matcher share one queue with concurrency 1, so two matcher runs
  // never overlap and the per-issue cap cannot be exceeded by a race.
  const eventsQueue = createEventsQueue(config.valkeyUrl);
  await eventsQueue.upsertJobScheduler("match", { every: MATCH_EVERY_MS }, { name: "match" });

  const eventsWorker = new Worker<EventsJob>(
    EVENTS_QUEUE,
    async (job) => {
      // The scheduled matcher run carries no data, so the job name is checked first.
      const data = job.data;
      if (job.name === "match" || data.kind === "match") {
        await runMatchOnce();
        return;
      }
      const aliases = await loadAliases(ctx);
      const outcome = await applyGitHubEvent(ctx, aliases, data);
      log.info("github event applied", { kind: data.kind, action: data.action, outcome });
      if (outcome !== "skipped-repo" && outcome !== "skipped-stale" && outcome !== "skipped-unknown") {
        await eventsQueue.add("match", { kind: "match" }, { jobId: "match-now", removeOnComplete: true });
      }
    },
    { connection, concurrency: 1 },
  );
  eventsWorker.on("failed", (job, err) =>
    log.error("github event job failed", { name: job?.name, error: String(err) }),
  );

  async function runMatchOnce(): Promise<void> {
    if (!config.alertLinkSecret) {
      log.warn("match skipped: ALERT_LINK_SECRET is not set");
      return;
    }
    await runMatchJob({
      ...matchOptions,
      linkSecret: config.alertLinkSecret,
      now: new Date(),
      log: (msg: string, meta?: Record<string, unknown>) => log.info(msg, meta),
    });
  }

  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      if (job.name === "poll") {
        const aliases = await loadAliases(ctx);
        await pollOnce(ctx, config.pollLabels, aliases);
        return;
      }
      if (job.name === "recheck") {
        await recheckOnce(ctx);
        return;
      }
      if (job.name === "quality") {
        await qualityOnce(ctx);
        return;
      }
      if (job.name === "gharchive") {
        await gharchiveOnce(ctx);
        return;
      }
      throw new Error(`unknown job ${job.name}`);
    },
    { connection, concurrency: 1 },
  );
  worker.on("failed", (job, err) => log.error("job failed", { name: job?.name, error: String(err) }));
  log.info("worker started", { labels: config.pollLabels.length });

  const shutdown = async () => {
    await worker.close();
    await eventsWorker.close();
    await queue.close();
    await eventsQueue.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
