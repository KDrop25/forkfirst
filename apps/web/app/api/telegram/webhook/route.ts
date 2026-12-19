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

  const bot = new Bot(token);
  bot.command("start", async (ctx) => {
    const code = (ctx.match ?? "").trim();
    const now = new Date();
    const [row] = code
      ? await appDb()
          .select()
          .from(telegramLinkCodes)
          .where(
            and(
              eq(telegramLinkCodes.code, code),
              isNull(telegramLinkCodes.usedAt),
              gt(telegramLinkCodes.expiresAt, now),
            ),
          )
      : [];
    if (!row) {
      await ctx.reply("That code is invalid or has expired. Create a new one on the ForkFirst Alerts page.");
      return;
    }
    const chatId = String(ctx.chat.id);
    const name = ctx.from?.username ?? ctx.from?.first_name ?? "Telegram";
    await appDb()
      .insert(alertChannels)
      .values({ userId: row.userId, kind: "telegram", address: chatId, meta: { name }, confirmedAt: now })
      .onConflictDoUpdate({
        target: [alertChannels.userId, alertChannels.kind, alertChannels.address],
        set: { confirmedAt: now, pausedUntil: null },
      });
    await appDb().update(telegramLinkCodes).set({ usedAt: now }).where(eq(telegramLinkCodes.code, code));
    await ctx.reply(
      "Connected. You will get ForkFirst alerts here. Send /start again with a new code to link another account.",
    );
  });

  const handle = webhookCallback(bot, "std/http", { secretToken: secret });
  return handle(req);
}
