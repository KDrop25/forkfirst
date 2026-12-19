import * as webpush from "web-push";
import type { PushSubscriptionKeys, PushTransport, SendResult } from "./types.js";

/** Web push transport using VAPID. The subject must be a real contact URI, not localhost. */
export function createPushTransport(opts: {
  subject: string;
  publicKey: string;
  privateKey: string;
  /** Replaceable for tests. The default is web-push, which signs with VAPID and encrypts the payload. */
  sendNotification?: typeof webpush.sendNotification;
}): PushTransport {
  webpush.setVapidDetails(opts.subject, opts.publicKey, opts.privateKey);
  const sendNotification = opts.sendNotification ?? webpush.sendNotification;
  return {
    async send(sub: PushSubscriptionKeys, payload): Promise<SendResult> {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          { TTL: 3600 },
        );
        return { ok: true };
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410)
          return { ok: false, reason: "subscription_gone", retryable: false, gone: true };
        return {
          ok: false,
          reason: code ? `push_${code}` : "network",
          retryable: code === 429 || code === undefined || code >= 500,
        };
      }
    },
  };
}
