import { createResendTransport } from "./email.js";
import { createFakeTransports } from "./fake.js";
import { createPushTransport } from "./push.js";
import { createTelegramTransport } from "./telegram.js";
import type { Transports } from "./types.js";

export { createResendTransport } from "./email.js";
export { createFakeTransports } from "./fake.js";
export { createPushTransport } from "./push.js";
export { createTelegramTransport } from "./telegram.js";
export * from "./types.js";

/**
 * Builds the three channel transports from env. ALERT_TRANSPORT=fake records everything to
 * FAKE_OUTBOX_FILE instead of sending. A channel without its credentials is null, which the UI reports as "Not set up".
 */
export function transportsFromEnv(env: NodeJS.ProcessEnv = process.env): Transports {
  if (env.ALERT_TRANSPORT === "fake") {
    if (!env.FAKE_OUTBOX_FILE) throw new Error("FAKE_OUTBOX_FILE is required when ALERT_TRANSPORT=fake");
    return createFakeTransports({ outboxFile: env.FAKE_OUTBOX_FILE });
  }
  return {
    email:
      env.RESEND_API_KEY && env.ALERT_FROM_EMAIL
        ? createResendTransport({ apiKey: env.RESEND_API_KEY, from: env.ALERT_FROM_EMAIL })
        : null,
    telegram: env.TELEGRAM_BOT_TOKEN
      ? createTelegramTransport({
          token: env.TELEGRAM_BOT_TOKEN,
          apiRoot: env.TELEGRAM_API_ROOT || undefined,
        })
      : null,
    push:
      env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
        ? createPushTransport({
            subject: env.VAPID_SUBJECT,
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY,
          })
        : null,
  };
}
