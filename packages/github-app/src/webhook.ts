import { type ParsedEvent, parseWebhook } from "./events.js";
import { verifySignature } from "./signature.js";

export const MAX_WEBHOOK_BYTES = 1_000_000;

export interface HeaderReader {
  get(name: string): string | null;
}

export interface WebhookDeps {
  /** GITHUB_APP_WEBHOOK_SECRET. When unset the endpoint answers 404 and accepts nothing. */
  secret: string | undefined;
  /** Queues the event. The delivery GUID is the job id, so a redelivery of the same delivery is not queued twice. */
  enqueue: (jobId: string, event: ParsedEvent) => Promise<unknown>;
  maxBytes?: number;
}

export interface WebhookOutcome {
  status: number;
  message: string;
}

/**
 * Handles one webhook delivery. Pure apart from the injected enqueue, so the route stays a thin wrapper
 * and the signature, replay and error rules are tested directly. Nothing here writes to GitHub.
 */
export async function handleWebhook(
  body: Uint8Array,
  headers: HeaderReader,
  deps: WebhookDeps,
): Promise<WebhookOutcome> {
  if (!deps.secret) return { status: 404, message: "not configured" };
  if (body.byteLength > (deps.maxBytes ?? MAX_WEBHOOK_BYTES))
    return { status: 413, message: "payload too large" };
  if (!verifySignature(deps.secret, body, headers.get("x-hub-signature-256"))) {
    return { status: 401, message: "bad signature" };
  }
  const delivery = headers.get("x-github-delivery");
  if (!delivery) return { status: 400, message: "missing delivery id" };
  const event = headers.get("x-github-event") ?? "";
  if (event === "ping") return { status: 200, message: "pong" };
  if (event !== "issues" && event !== "label") return { status: 202, message: "ignored" };

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return { status: 400, message: "invalid json" };
  }
  const parsed = parseWebhook(event, payload);
  if (!parsed) return { status: 202, message: "ignored" };

  await deps.enqueue(delivery, parsed);
  return { status: 202, message: "queued" };
}
