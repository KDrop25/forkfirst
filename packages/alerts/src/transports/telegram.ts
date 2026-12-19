import { Api, GrammyError, HttpError } from "grammy";
import { TelegramLimiter } from "../ratelimit.js";
import type { SendResult, TelegramTransport } from "./types.js";

const MAX_ATTEMPTS = 3;

/** grammY transport. Spaces sends with the limiter and retries 429 after the time Telegram asks for. */
export function createTelegramTransport(opts: {
  token: string;
  /** Bot API base URL. Defaults to api.telegram.org; tests point it at a local fake. */
  apiRoot?: string;
  limiter?: TelegramLimiter;
  sleep?: (ms: number) => Promise<void>;
}): TelegramTransport {
  const api = new Api(opts.token, opts.apiRoot ? { apiRoot: opts.apiRoot } : undefined);
  const limiter = opts.limiter ?? new TelegramLimiter();
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  return {
    async send(chatId: string, text: string): Promise<SendResult> {
      let lastReason = "unknown";
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const wait = limiter.reserve(chatId);
        if (wait > 0) await sleep(wait);
        try {
          await api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true } });
          return { ok: true };
        } catch (err) {
          if (err instanceof GrammyError) {
            if (err.error_code === 429) {
              lastReason = "rate_limited";
              limiter.penalize(chatId, err.parameters.retry_after ?? 1);
              continue;
            }
            // 403 means the user blocked the bot or left; 400 means a bad chat id. Neither is retried.
            return { ok: false, reason: `telegram_${err.error_code}`, retryable: err.error_code >= 500 };
          }
          if (err instanceof HttpError) {
            lastReason = "network";
            continue;
          }
          return { ok: false, reason: "unknown", retryable: false };
        }
      }
      return { ok: false, reason: lastReason, retryable: true };
    },
  };
}
