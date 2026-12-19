/**
 * Telegram send scheduler. Spaces messages so the bot never exceeds `globalPerSecond` overall
 * (Telegram allows 30; we stay under 25) and never more than one message per second per chat.
 * It only reserves send times. The caller waits for the returned delay.
 */
export class TelegramLimiter {
  private nextGlobal: number;
  private readonly chatFree = new Map<string, number>();
  private readonly gapMs: number;

  constructor(
    private readonly opts: { globalPerSecond?: number; perChatMs?: number; now?: () => number } = {},
  ) {
    const perSecond = opts.globalPerSecond ?? 20;
    if (perSecond <= 0 || perSecond > 25) throw new Error("globalPerSecond must be 1 to 25");
    this.gapMs = 1000 / perSecond;
    this.nextGlobal = 0;
  }

  private clock(): number {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  /** Reserves the next send slot for a chat and returns how many ms to wait before sending. */
  reserve(chatId: string): number {
    const now = this.clock();
    const at = Math.max(now, this.nextGlobal, this.chatFree.get(chatId) ?? 0);
    this.nextGlobal = at + this.gapMs;
    this.chatFree.set(chatId, at + (this.opts.perChatMs ?? 1000));
    return at - now;
  }

  /** Telegram answered 429: hold this chat for the requested number of seconds. */
  penalize(chatId: string, retryAfterSeconds: number): void {
    const until = this.clock() + Math.max(1, retryAfterSeconds) * 1000;
    this.chatFree.set(chatId, Math.max(until, this.chatFree.get(chatId) ?? 0));
  }
}
