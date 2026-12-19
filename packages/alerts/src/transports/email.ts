import { Resend } from "resend";
import type { EmailMessage, EmailTransport, SendResult } from "./types.js";

/** Resend SDK transport. Headers (List-Unsubscribe) are passed through unchanged. */
export function createResendTransport(opts: { apiKey: string; from: string }): EmailTransport {
  const resend = new Resend(opts.apiKey);
  return {
    async send(m: EmailMessage): Promise<SendResult> {
      try {
        const { error } = await resend.emails.send({
          from: opts.from,
          to: m.to,
          subject: m.subject,
          text: m.text,
          html: m.html,
          headers: m.headers,
        });
        if (error) {
          const retryable = error.name === "rate_limit_exceeded" || error.name === "application_error";
          return { ok: false, reason: error.name, retryable };
        }
        return { ok: true };
      } catch {
        return { ok: false, reason: "network", retryable: true };
      }
    },
  };
}
