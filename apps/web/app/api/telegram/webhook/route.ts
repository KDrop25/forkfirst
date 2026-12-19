import { alertChannels, telegramLinkCodes } from "@forkfirst/db";
import { and, eq, gt, isNull } from "drizzle-orm";
import { Bot, webhookCallback } from "grammy";
import { appDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Telegram bot webhook. A user opens the deep link t.me/<bot>?start=<code> from the Alerts page.
 * The code is single use and expires after 10 minutes. Telegram must send the secret token header.
 */
export async function POST(req: Request): Promise<Response> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !secret) return new Response("not configured", { status: 404 });

  // TELEGRAM_API_ROOT is set only by tests, to point the bot at a local fake of the Bot API.
  const apiRoot = process.env.TELEGRAM_API_ROOT || undefined;
  const bot = new Bot(token, apiRoot ? { client: { apiRoot } } : undefined);
  bot.command("start", async (ctx) => {
    const code = (ctx.match ?? "").trim();
    const now = new Date();
    // Claim the code in one statement. Two deliveries of the same code cannot both succeed.
    const [claimed] = code
      ? await appDb()
          .update(telegramLinkCodes)
          .set({ usedAt: now })
          .where(
            and(
              eq(telegramLinkCodes.code, code),
              isNull(telegramLinkCodes.usedAt),
              gt(telegramLinkCodes.expiresAt, now),
            ),
          )
          .returning({ userId: telegramLinkCodes.userId })
      : [];
    if (!claimed) {
      await ctx.reply("That code is invalid or has expired. Create a new one on the ForkFirst Alerts page.");
      return;
    }
    const chatId = String(ctx.chat.id);
    const name = ctx.from?.username ?? ctx.from?.first_name ?? "Telegram";
    await appDb()
      .insert(alertChannels)
      .values({ userId: claimed.userId, kind: "telegram", address: chatId, meta: { name }, confirmedAt: now })
      .onConflictDoUpdate({
        target: [alertChannels.userId, alertChannels.kind, alertChannels.address],
        set: { confirmedAt: now, pausedUntil: null },
      });
    await ctx.reply(
      "Connected. You will get ForkFirst alerts here. Send /start again with a new code to link another account.",
    );
  });

  const handle = webhookCallback(bot, "std/http", { secretToken: secret });
  return handle(req);
}
