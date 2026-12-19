export type SendResult =
  | { ok: true }
  | {
      ok: false;
      reason: string;
      /** True when a later attempt could succeed (network, 5xx, 429). */
      retryable: boolean;
      /** True when the destination is gone for good (push 404/410). The caller removes the channel. */
      gone?: boolean;
    };

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

export interface EmailTransport {
  send(message: EmailMessage): Promise<SendResult>;
}

export interface TelegramTransport {
  send(chatId: string, text: string): Promise<SendResult>;
}

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushTransport {
  send(sub: PushSubscriptionKeys, payload: { title: string; body: string; url: string }): Promise<SendResult>;
}

/** A missing transport means that channel is not configured on this server. */
export interface Transports {
  email: EmailTransport | null;
  telegram: TelegramTransport | null;
  push: PushTransport | null;
}
