import { createEventsQueue } from "@forkfirst/github-app";

type EventsQueue = ReturnType<typeof createEventsQueue>;

// One queue connection per server process, kept on globalThis so dev hot reload does not leak connections.
const g = globalThis as unknown as { __forkfirstEvents?: EventsQueue };

/** The queue the webhook writes to. The worker reads it. */
export function appEventQueue(): EventsQueue {
  if (!g.__forkfirstEvents) {
    const url = process.env.VALKEY_URL;
    if (!url) throw new Error("VALKEY_URL is required to queue GitHub events");
    g.__forkfirstEvents = createEventsQueue(url);
  }
  return g.__forkfirstEvents;
}
