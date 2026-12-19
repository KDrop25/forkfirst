import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { createPushTransport } from "./push.js";
import { createTelegramTransport } from "./telegram.js";

const TOKEN = "123456:TEST-TOKEN";

interface Recorded {
  path: string;
  body: Record<string, unknown>;
}

/** A local stand-in for the Telegram Bot API. Each test queues the responses it wants. */
describe("telegram transport against a local Bot API fake", () => {
  let server: Server;
  let root: string;
  let recorded: Recorded[];
  let queued: Array<{ status: number; body: unknown }>;

  beforeAll(async () => {
    server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      recorded.push({ path: req.url ?? "", body: raw ? JSON.parse(raw) : {} });
      const next = queued.shift() ?? { status: 200, body: { ok: true, result: {} } };
      res.writeHead(next.status, { "content-type": "application/json" });
      res.end(JSON.stringify(next.body));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  beforeEach(() => {
    recorded = [];
    queued = [];
  });

  const noSleep = async () => {};

  it("sends the alert text to the chat id through the configured API root", async () => {
    const transport = createTelegramTransport({ token: TOKEN, apiRoot: root, sleep: noSleep });
    const result = await transport.send("4242", "hello there");
    expect(result).toEqual({ ok: true });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.path).toBe(`/bot${TOKEN}/sendMessage`);
    expect(recorded[0]?.body).toMatchObject({ chat_id: "4242", text: "hello there" });
  });

  it("does not retry a 403 (user blocked the bot)", async () => {
    queued.push({
      status: 403,
      body: { ok: false, error_code: 403, description: "Forbidden: bot was blocked" },
    });
    const result = await createTelegramTransport({ token: TOKEN, apiRoot: root, sleep: noSleep }).send(
      "1",
      "x",
    );
    expect(result).toEqual({ ok: false, reason: "telegram_403", retryable: false });
    expect(recorded).toHaveLength(1);
  });

  it("does not retry a 400 (bad chat id)", async () => {
    queued.push({
      status: 400,
      body: { ok: false, error_code: 400, description: "Bad Request: chat not found" },
    });
    const result = await createTelegramTransport({ token: TOKEN, apiRoot: root, sleep: noSleep }).send(
      "1",
      "x",
    );
    expect(result).toEqual({ ok: false, reason: "telegram_400", retryable: false });
  });

  it("waits for the retry_after Telegram asks for, then succeeds on the next attempt", async () => {
    queued.push({
      status: 429,
      body: { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 2 } },
    });
    const waits: number[] = [];
    const result = await createTelegramTransport({
      token: TOKEN,
      apiRoot: root,
      sleep: async (ms) => {
        waits.push(ms);
      },
    }).send("77", "retry me");
    expect(result).toEqual({ ok: true });
    expect(recorded).toHaveLength(2);
    expect(waits.some((ms) => ms >= 2000)).toBe(true);
  });

  it("reports a 5xx as retryable", async () => {
    queued.push({ status: 500, body: { ok: false, error_code: 500, description: "Internal" } });
    queued.push({ status: 500, body: { ok: false, error_code: 500, description: "Internal" } });
    queued.push({ status: 500, body: { ok: false, error_code: 500, description: "Internal" } });
    const result = await createTelegramTransport({ token: TOKEN, apiRoot: root, sleep: noSleep }).send(
      "1",
      "x",
    );
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ retryable: true });
  });
});

describe("push transport", () => {
  type Call = { endpoint: string; payload: string };
  const sub = { endpoint: "https://push.example.test/send/abc", p256dh: "p", auth: "a" };
  const generated = generateVAPIDKeys();
  const keys = {
    subject: "mailto:alerts@example.test",
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  };

  function transportWith(error?: { statusCode?: number } | Error) {
    const calls: Call[] = [];
    const transport = createPushTransport({
      ...keys,
      sendNotification: (async (s: { endpoint: string }, payload?: string | Buffer | null) => {
        calls.push({ endpoint: s.endpoint, payload: String(payload) });
        if (error) throw Object.assign(error instanceof Error ? error : new Error("push"), error);
        return { statusCode: 201, body: "", headers: {} };
      }) as never,
    });
    return { transport, calls };
  }

  const payload = { title: "New issue", body: "acme/widgets#7", url: "https://forkfirst.example/issues/7" };

  it("delivers the JSON payload to the subscription endpoint", async () => {
    const { transport, calls } = transportWith();
    expect(await transport.send(sub, payload)).toEqual({ ok: true });
    expect(calls).toEqual([{ endpoint: sub.endpoint, payload: JSON.stringify(payload) }]);
  });

  it("treats 404 and 410 as a gone subscription so the channel is removed", async () => {
    for (const statusCode of [404, 410]) {
      const { transport } = transportWith({ statusCode });
      expect(await transport.send(sub, payload)).toEqual({
        ok: false,
        reason: "subscription_gone",
        retryable: false,
        gone: true,
      });
    }
  });

  it("retries 429 and 5xx, and reports a transport failure with no status as retryable", async () => {
    expect(await transportWith({ statusCode: 429 }).transport.send(sub, payload)).toEqual({
      ok: false,
      reason: "push_429",
      retryable: true,
    });
    expect(await transportWith({ statusCode: 503 }).transport.send(sub, payload)).toEqual({
      ok: false,
      reason: "push_503",
      retryable: true,
    });
    expect(await transportWith(new Error("socket hang up")).transport.send(sub, payload)).toEqual({
      ok: false,
      reason: "network",
      retryable: true,
    });
  });

  it("does not retry other client errors such as 400", async () => {
    expect(await transportWith({ statusCode: 400 }).transport.send(sub, payload)).toEqual({
      ok: false,
      reason: "push_400",
      retryable: false,
    });
  });
});
