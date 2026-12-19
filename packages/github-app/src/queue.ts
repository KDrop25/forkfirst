import { type ConnectionOptions, Queue } from "bullmq";
import type { ParsedEvent } from "./events.js";

/** Job asking the worker to run the matcher now. */
export interface MatchTrigger {
  kind: "match";
}

export type EventsJob = ParsedEvent | MatchTrigger;

/** BullMQ queue for GitHub events and the matcher runs they trigger. The worker consumes it. */
export const EVENTS_QUEUE = "forkfirst-events";

/** Parses redis://[user:pass@]host[:port][/db] into BullMQ connection options. */
export function eventsConnection(url: string): ConnectionOptions {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 6379,
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : undefined,
    maxRetriesPerRequest: null,
  };
}

/** Keeps finished jobs for an hour so a redelivered GitHub delivery is recognised and not queued twice. */
export function createEventsQueue(valkeyUrl: string): Queue<EventsJob> {
  return new Queue<EventsJob>(EVENTS_QUEUE, {
    connection: eventsConnection(valkeyUrl),
    defaultJobOptions: { removeOnComplete: { age: 3600 }, removeOnFail: { age: 86_400 } },
  });
}
