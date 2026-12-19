import { createDb, runMigrations, seedReferenceData } from "@forkfirst/db";
import { createGitHubClient } from "@forkfirst/github";
import { Queue, Worker } from "bullmq";
import { connectionFromUrl, loadConfig } from "./config.js";
import { consoleLogger, type JobContext } from "./context.js";
import { RequestPacer } from "./pacer.js";
import { loadAliases, pollOnce } from "./poll.js";
import { recheckOnce } from "./recheck.js";

export const QUEUE_NAME = "forkfirst";
const POLL_EVERY_MS = 60_000;
const RECHECK_EVERY_MS = 20 * 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const log = consoleLogger(config.logLevel);
  const { db, pool } = createDb(config.databaseUrl);
  await runMigrations(db);
  await seedReferenceData(db);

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
      throw new Error(`unknown job ${job.name}`);
    },
    { connection, concurrency: 1 },
  );
  worker.on("failed", (job, err) => log.error("job failed", { name: job?.name, error: String(err) }));
  log.info("worker started", { labels: config.pollLabels.length });

  const shutdown = async () => {
    await worker.close();
    await queue.close();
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
