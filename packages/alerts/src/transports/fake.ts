import { appendFileSync } from "node:fs";
import type {
  EmailMessage,
  EmailTransport,
  PushSubscriptionKeys,
  PushTransport,
  SendResult,
  TelegramTransport,
  Transports,
} from "./types.js";

export interface FakeOptions {
  /** JSON-lines file every fake send is appended to. Tests read it. */
  outboxFile: string;
  /** Return a failure reason to simulate a failed send to this destination. */
  failFor?: (destination: string) => string | null;
  now?: () => Date;
}

/** Records every message to a file instead of sending it. Used by tests and local demos. */
export function createFakeTransports(opts: FakeOptions): Transports {
  const now = opts.now ?? (() => new Date());
  const record = (entry: Record<string, unknown>, destination: string): SendResult => {
    const failure = opts.failFor?.(destination);
    if (failure) return { ok: false, reason: failure, retryable: false };
    appendFileSync(opts.outboxFile, `${JSON.stringify({ ...entry, at: now().toISOString() })}\n`);
    return { ok: true };
  };
  const email: EmailTransport = {
    send: async (m: EmailMessage) => record({ kind: "email", ...m }, m.to),
  };
  const telegram: TelegramTransport = {
    send: async (chatId, text) => record({ kind: "telegram", chatId, text }, chatId),
  };
  const push: PushTransport = {
    send: async (sub: PushSubscriptionKeys, payload) =>
      record({ kind: "push", endpoint: sub.endpoint, ...payload }, sub.endpoint),
  };
  return { email, telegram, push };
}
