import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { ParsedEvent } from "./events.js";
import { signBody } from "./signature.js";
import { type HeaderReader, handleWebhook, MAX_WEBHOOK_BYTES } from "./webhook.js";

const SECRET = "test-webhook-secret-123";
const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const raw = (name: string): Uint8Array => new Uint8Array(readFileSync(resolve(FIXTURES, name)));

function headers(values: Record<string, string>): HeaderReader {
  const map = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name) => map.get(name.toLowerCase()) ?? null };
}

function signed(event: string, body: Uint8Array, delivery = "72d3162e-cc78-11e3-81ab-4c9367dc0958") {
  return headers({
    "X-GitHub-Event": event,
    "X-GitHub-Delivery": delivery,
    "X-Hub-Signature-256": signBody(SECRET, body),
  });
}

describe("handleWebhook", () => {
  it("answers 404 and accepts nothing when no secret is configured", async () => {
    const enqueue = vi.fn();
    const out = await handleWebhook(raw("issues-opened.json"), signed("issues", raw("issues-opened.json")), {
      secret: undefined,
      enqueue,
    });
    expect(out.status).toBe(404);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rejects a bad signature with 401 and queues nothing", async () => {
    const body = raw("issues-opened.json");
    const enqueue = vi.fn();
    const out = await handleWebhook(
      body,
      headers({ "X-GitHub-Event": "issues", "X-GitHub-Delivery": "d1", "X-Hub-Signature-256": "sha256=00" }),
      {
        secret: SECRET,
        enqueue,
      },
    );
    expect(out.status).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rejects a body changed after signing", async () => {
    const body = raw("issues-opened.json");
    const hdrs = signed("issues", body);
    const changed = new Uint8Array([...body, 32]);
    const enqueue = vi.fn();
    expect((await handleWebhook(changed, hdrs, { secret: SECRET, enqueue })).status).toBe(401);
  });

  it("answers 413 for a payload over the size limit before checking anything else", async () => {
    const big = new Uint8Array(MAX_WEBHOOK_BYTES + 1);
    const out = await handleWebhook(big, headers({}), { secret: SECRET, enqueue: vi.fn() });
    expect(out.status).toBe(413);
  });

  it("answers 400 when the delivery id is missing", async () => {
    const body = raw("issues-opened.json");
    const hdrs = headers({ "X-GitHub-Event": "issues", "X-Hub-Signature-256": signBody(SECRET, body) });
    expect((await handleWebhook(body, hdrs, { secret: SECRET, enqueue: vi.fn() })).status).toBe(400);
  });

  it("answers the ping event with 200 and queues nothing", async () => {
    const body = raw("ping.json");
    const enqueue = vi.fn();
    const out = await handleWebhook(body, signed("ping", body), { secret: SECRET, enqueue });
    expect(out.status).toBe(200);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("answers 202 and ignores events the app did not subscribe to", async () => {
    const body = raw("issues-opened.json");
    const enqueue = vi.fn();
    expect((await handleWebhook(body, signed("star", body), { secret: SECRET, enqueue })).status).toBe(202);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("answers 400 for invalid JSON", async () => {
    const body = new TextEncoder().encode("{not json");
    const out = await handleWebhook(body, signed("issues", body), { secret: SECRET, enqueue: vi.fn() });
    expect(out.status).toBe(400);
  });

  it("queues a valid event with the delivery id as the job id", async () => {
    const body = raw("issues-labeled.json");
    const enqueue = vi.fn(async (_jobId: string, _event: ParsedEvent) => undefined);
    const out = await handleWebhook(body, signed("issues", body, "delivery-abc"), {
      secret: SECRET,
      enqueue,
    });
    expect(out.status).toBe(202);
    expect(enqueue).toHaveBeenCalledOnce();
    const [jobId, event] = enqueue.mock.calls[0] ?? [];
    expect(jobId).toBe("delivery-abc");
    expect(event).toMatchObject({ kind: "issue", action: "labeled", repoFullName: "acme/widgets" });
  });

  it("replays every sample payload through the endpoint", async () => {
    const samples: Array<[string, string]> = [
      ["issues", "issues-opened.json"],
      ["issues", "issues-labeled.json"],
      ["issues", "issues-assigned.json"],
      ["issues", "issues-closed.json"],
      ["issues", "issues-stale-edit.json"],
      ["label", "label-edited.json"],
      ["label", "label-deleted.json"],
    ];
    const enqueue = vi.fn(async () => undefined);
    for (const [event, file] of samples) {
      const body = raw(file);
      const out = await handleWebhook(body, signed(event, body, `replay-${file}`), {
        secret: SECRET,
        enqueue,
      });
      expect(out.status, file).toBe(202);
    }
    expect(enqueue).toHaveBeenCalledTimes(samples.length);
  });
});
