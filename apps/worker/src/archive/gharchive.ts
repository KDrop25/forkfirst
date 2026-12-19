import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import type { Logger } from "../context.js";

export const GHARCHIVE_BASE_URL = "https://data.gharchive.org";

const HOUR_MS = 3_600_000;

/**
 * Hourly archive files for the last `days` full days, oldest first. The current hour is left out because
 * GH Archive publishes each file after the hour has ended.
 * File names are `YYYY-MM-DD-H.json.gz` with the hour unpadded, for example 2026-12-18-0.json.gz.
 */
export function hourlyArchiveUrls(now: Date, days = 7, base = GHARCHIVE_BASE_URL): string[] {
  const lastFull = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - HOUR_MS;
  const first = lastFull - days * 24 * HOUR_MS + HOUR_MS;
  const urls: string[] = [];
  for (let t = first; t <= lastFull; t += HOUR_MS) {
    const d = new Date(t);
    const stamp = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}-${d.getUTCHours()}`;
    urls.push(`${base}/${stamp}.json.gz`);
  }
  return urls;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export interface LabelCountAccumulator {
  /** Normalised label key to number of "labeled" issue events in the window. */
  counts: Map<string, number>;
  events: number;
  malformed: number;
  /** Field name to number of events where it was missing. */
  missingFields: Map<string, number>;
}

export function newAccumulator(): LabelCountAccumulator {
  return { counts: new Map(), events: 0, malformed: 0, missingFields: new Map() };
}

type Read = { kind: "label"; name: string } | { kind: "other" } | { kind: "missing"; fields: string[] };

/**
 * Reads one archive event. Checks each field (type, payload.action, payload.label.name) before using it. Only IssuesEvent with
 * action "labeled" counts; every other event is "other". Missing fields are reported, never guessed.
 */
export function readLabelEvent(event: unknown): Read {
  if (!event || typeof event !== "object") return { kind: "missing", fields: ["type"] };
  const e = event as Record<string, unknown>;
  if (e.type === undefined) return { kind: "missing", fields: ["type"] };
  if (e.type !== "IssuesEvent") return { kind: "other" };

  const payload = (e.payload && typeof e.payload === "object" ? e.payload : undefined) as
    | Record<string, unknown>
    | undefined;
  if (payload?.action === undefined) return { kind: "missing", fields: ["payload.action"] };
  if (payload.action !== "labeled") return { kind: "other" };

  const label = (payload.label && typeof payload.label === "object" ? payload.label : undefined) as
    | Record<string, unknown>
    | undefined;
  if (typeof label?.name !== "string") return { kind: "missing", fields: ["payload.label.name"] };
  return { kind: "label", name: label.name };
}

/**
 * Counts labelled issue events from NDJSON lines. Blank and unparseable lines count as malformed.
 * Missing fields are logged once per field, with the total at the end of the run (see logMissingFields).
 */
export async function countLabelLines(
  lines: Iterable<string> | AsyncIterable<string>,
  acc: LabelCountAccumulator,
  log: Logger,
  normalise: (name: string) => string,
): Promise<LabelCountAccumulator> {
  for await (const line of lines) {
    if (line.trim() === "") continue;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      acc.malformed += 1;
      continue;
    }
    acc.events += 1;
    const read = readLabelEvent(event);
    if (read.kind === "missing") {
      for (const field of read.fields) {
        const seen = acc.missingFields.get(field) ?? 0;
        if (seen === 0) log.warn("gharchive payload field missing", { field });
        acc.missingFields.set(field, seen + 1);
      }
      continue;
    }
    if (read.kind === "label") {
      const key = normalise(read.name);
      if (key) acc.counts.set(key, (acc.counts.get(key) ?? 0) + 1);
    }
  }
  return acc;
}

export function logMissingFields(acc: LabelCountAccumulator, log: Logger): void {
  for (const [field, n] of acc.missingFields)
    log.warn("gharchive field missing in events", { field, events: n });
}

/**
 * Opens one hourly file as a stream of lines. Returns null when GH Archive has no file for that hour (404).
 * Plain HTTP GET and gunzip only.
 */
export async function openHourlyFile(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AsyncIterable<string> | null> {
  const res = await fetchImpl(url);
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error(`GH Archive ${url} returned HTTP ${res.status}`);
  const gunzip = createGunzip();
  Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream).pipe(gunzip);
  return createInterface({ input: gunzip, crlfDelay: Number.POSITIVE_INFINITY });
}
