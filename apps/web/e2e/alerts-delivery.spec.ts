import { execFileSync } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { type APIRequestContext, expect, test } from "@playwright/test";

// Matches TEST_ENV in playwright.config.ts.
const SITE_URL = "http://localhost:3100";
const LINK_SECRET = "e2e-only-link-secret-0123456789";
const TELEGRAM_SECRET = "e2e-telegram-webhook-secret";
const FAKE_BOT_PORT = 3199;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";

const tag = `alerts${Date.now()}`;
const USER_ID = `u-${tag}`;
const EMAIL = `${tag}@example.test`;

interface BotCall {
  method: string;
  body: Record<string, unknown>;
}

/** Runs one operation in e2e/alerts-db.mjs, which is the only place that touches Postgres for this spec. */
function dbOp<T = Record<string, unknown>>(op: string, args: Record<string, unknown> = {}): T {
  const out = execFileSync(process.execPath, [path.join(__dirname, "alerts-db.mjs")], {
    input: JSON.stringify({ op, args }),
    env: {
      ...process.env,
      DATABASE_URL,
      SITE_URL,
      ALERT_LINK_SECRET: LINK_SECRET,
    },
    encoding: "utf8",
  });
  return JSON.parse(out) as T;
}

/** Local stand-in for the Telegram Bot API. The app reaches it through TELEGRAM_API_ROOT in playwright.config.ts. */
let bot: Server;
let botCalls: BotCall[] = [];

test.beforeAll(async () => {
  bot = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const method = (req.url ?? "").split("/").pop() ?? "";
    botCalls.push({ method, body: raw ? JSON.parse(raw) : {} });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
  await new Promise<void>((r) => bot.listen(FAKE_BOT_PORT, "127.0.0.1", () => r()));
  dbOp("insertUser", { id: USER_ID, email: EMAIL });
});

test.afterAll(async () => {
  dbOp("deleteUser", { id: USER_ID });
  await new Promise<void>((r) => bot.close(() => r()));
});

function telegramUpdate(text: string, chatId: number) {
  return {
    update_id: Math.floor(Math.random() * 1e9),
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Tess" },
      from: { id: chatId, is_bot: false, first_name: "Tess", username: "tess" },
      text,
      entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]?.length ?? 6 }],
    },
  };
}

async function postWebhook(request: APIRequestContext, body: unknown, secret: string | null) {
  return request.post("/api/telegram/webhook", {
    data: body,
    headers: secret === null ? {} : { "x-telegram-bot-api-secret-token": secret },
  });
}

function sentText(): string | undefined {
  return botCalls.find((c) => c.method === "sendMessage")?.body.text as string | undefined;
}

test.describe("Telegram webhook links a chat by one-time code", () => {
  test("rejects a delivery without the secret token", async ({ request }) => {
    botCalls = [];
    const res = await postWebhook(request, telegramUpdate("/start nope", 1), null);
    expect(res.status()).toBe(401);
    // grammY may call getMe once on its own; nothing may be sent to the chat.
    expect(botCalls.some((c) => c.method === "sendMessage")).toBe(false);
  });

  test("a valid code links the chat once, and a replay from another chat is refused", async ({ request }) => {
    const code = `tg${tag.slice(-6)}`;
    dbOp("insertCode", { code, userId: USER_ID, expiresInMs: 10 * 60_000 });
    botCalls = [];

    const first = await postWebhook(request, telegramUpdate(`/start ${code}`, 555001), TELEGRAM_SECRET);
    expect(first.status()).toBe(200);
    const linked = dbOp<Array<{ address: string; confirmedAt: string | null }>>("telegramChannels", {
      userId: USER_ID,
    });
    expect(linked.map((c) => c.address)).toEqual(["555001"]);
    expect(linked[0]?.confirmedAt).not.toBeNull();
    expect(sentText()).toMatch(/^Connected\./);

    botCalls = [];
    const replay = await postWebhook(request, telegramUpdate(`/start ${code}`, 555002), TELEGRAM_SECRET);
    expect(replay.status()).toBe(200);
    expect(sentText()).toMatch(/invalid or has expired/);
    const after = dbOp<Array<{ address: string }>>("telegramChannels", { userId: USER_ID });
    expect(after.map((c) => c.address)).toEqual(["555001"]);
  });

  test("an expired code is refused", async ({ request }) => {
    const code = `old${tag.slice(-5)}`;
    dbOp("insertCode", { code, userId: USER_ID, expiresInMs: -60_000 });
    botCalls = [];
    const res = await postWebhook(request, telegramUpdate(`/start ${code}`, 555003), TELEGRAM_SECRET);
    expect(res.status()).toBe(200);
    expect(sentText()).toMatch(/invalid or has expired/);
  });
});

test.describe("one-click unsubscribe (RFC 8058)", () => {
  test("POST with a valid unsubscribe token removes the channel", async ({ request }) => {
    const { id: channelId } = dbOp<{ id: number }>("insertChannel", {
      userId: USER_ID,
      kind: "email",
      address: `unsub-${EMAIL}`,
    });
    const links = dbOp<{ unsubscribeApi: string }>("links", {
      userId: USER_ID,
      channelId,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    const url = new URL(links.unsubscribeApi);
    const res = await request.post(url.pathname + url.search, { form: { "List-Unsubscribe": "One-Click" } });
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("unsubscribed");
    expect(dbOp("channel", { id: channelId })).toBeNull();
  });

  test("POST with a pause token, or a tampered token, changes nothing", async ({ request }) => {
    const links = dbOp<{ pausePage: string }>("links", {
      userId: USER_ID,
      channelId: 999999,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    const pause = new URL(links.pausePage);
    const wrongAction = await request.post(`/api/alerts/unsubscribe${pause.search}`);
    expect(wrongAction.status()).toBe(400);
    const tampered = await request.post("/api/alerts/unsubscribe?t=bogus.token");
    expect(tampered.status()).toBe(400);
  });
});

test.describe("pause link", () => {
  test("pauses for 7 days and can be undone", async ({ page }) => {
    const { id: channelId } = dbOp<{ id: number }>("insertChannel", {
      userId: USER_ID,
      kind: "email",
      address: `pause-${EMAIL}`,
    });
    const links = dbOp<{ pausePage: string }>("links", {
      userId: USER_ID,
      channelId,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    await page.goto(new URL(links.pausePage).pathname + new URL(links.pausePage).search);
    await expect(page.getByRole("heading", { name: "Pause alerts for 7 days?" })).toBeVisible();
    await page.getByRole("button", { name: "Pause for 7 days" }).click();
    await expect(page.getByText("Alerts are paused for 7 days on this channel.")).toBeVisible();

    const paused = dbOp<{ pausedUntil: string | null }>("channel", { id: channelId });
    const days = (new Date(paused.pausedUntil ?? 0).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);

    await page.getByRole("button", { name: "Undo, resume now" }).click();
    await expect(page.getByText("Alerts are back on for this channel.")).toBeVisible();
    expect(dbOp<{ pausedUntil: string | null }>("channel", { id: channelId }).pausedUntil).toBeNull();
  });

  test("an invalid pause link says so", async ({ page }) => {
    await page.goto("/alerts/pause?t=bogus.token");
    await expect(page.getByText("This link is invalid or has expired.")).toBeVisible();
  });
});
