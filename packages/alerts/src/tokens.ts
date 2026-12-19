import { createHmac, timingSafeEqual } from "node:crypto";

export type LinkAction = "unsub" | "pause" | "confirm";

export interface LinkPayload {
  /** action: unsubscribe this channel, pause it for 7 days, or confirm it (double opt-in) */
  a: LinkAction;
  /** user id */
  u: string;
  /** channel id */
  c: number;
  /** expiry, unix seconds */
  e: number;
}

const b64url = (buf: Buffer): string => buf.toString("base64url");

function sign(body: string, secret: string): string {
  return b64url(createHmac("sha256", secret).update(body).digest());
}

/** Signed, expiring token for alert links. No database lookup is needed to verify one. */
export function signLink(payload: LinkPayload, secret: string): string {
  if (secret.length < 16) throw new Error("link secret too short");
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  return `${body}.${sign(body, secret)}`;
}

export function verifyLink(token: string, secret: string, nowSeconds: number): LinkPayload | null {
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const p = parsed as Partial<LinkPayload>;
  if (
    (p.a !== "unsub" && p.a !== "pause" && p.a !== "confirm") ||
    typeof p.u !== "string" ||
    typeof p.c !== "number" ||
    typeof p.e !== "number" ||
    p.e < nowSeconds
  ) {
    return null;
  }
  return { a: p.a, u: p.u, c: p.c, e: p.e };
}
