import { createHmac, timingSafeEqual } from "node:crypto";

/** The value GitHub puts in X-Hub-Signature-256 for a body: "sha256=" plus the hex HMAC of the raw bytes. */
export function signBody(secret: string, body: Uint8Array): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

/** Constant-time check of X-Hub-Signature-256 against the raw request body. Never throws. */
export function verifySignature(
  secret: string,
  body: Uint8Array,
  header: string | null | undefined,
): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(signBody(secret, body));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
