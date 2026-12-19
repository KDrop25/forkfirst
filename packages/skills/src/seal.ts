import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

/**
 * Field-level encryption for skill data at rest. AES-256-GCM with a fresh 12-byte nonce per value.
 * The two sub-keys come from one 32-byte master key (SKILL_DATA_KEY, base64) through HKDF, so the
 * encryption key and the blind-index key are never the same bytes.
 */
export interface SealKeys {
  encKey: Buffer;
  macKey: Buffer;
}

export function sealKeysFrom(masterBase64: string): SealKeys {
  const master = Buffer.from(masterBase64, "base64");
  if (master.length !== 32) throw new Error("SKILL_DATA_KEY must be 32 bytes, base64 encoded");
  const derive = (label: string) =>
    Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), Buffer.from(`forkfirst:${label}`), 32));
  return { encKey: derive("enc"), macKey: derive("mac") };
}

/** Reads SKILL_DATA_KEY. Throws when it is missing, so skill features fail closed. */
export function sealKeysFromEnv(env: NodeJS.ProcessEnv = process.env): SealKeys {
  const value = env.SKILL_DATA_KEY;
  if (!value) throw new Error("SKILL_DATA_KEY is not set");
  return sealKeysFrom(value);
}

const b64 = (buf: Buffer) => buf.toString("base64url");

export function seal(keys: SealKeys, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.encKey, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${b64(iv)}.${b64(tag)}.${b64(ct)}`;
}

export function open(keys: SealKeys, sealed: string): string {
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("unknown sealed format");
  const [, ivPart, tagPart, ctPart] = parts as [string, string, string, string];
  const decipher = createDecipheriv("aes-256-gcm", keys.encKey, Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctPart, "base64url")), decipher.final()]).toString(
    "utf8",
  );
}

/** Keyed hash of a value, so uniqueness can be enforced without storing the value in clear. */
export function blindIndex(keys: SealKeys, value: string): string {
  return createHmac("sha256", keys.macKey).update(value, "utf8").digest("hex");
}
