import { describe, expect, it } from "vitest";
import { signBody, verifySignature } from "./signature.js";

const SECRET = "test-webhook-secret-123";
const body = new TextEncoder().encode('{"action":"opened"}');

describe("webhook signature", () => {
  it("accepts the signature GitHub would send for the same bytes", () => {
    expect(verifySignature(SECRET, body, signBody(SECRET, body))).toBe(true);
  });

  it("uses the sha256= prefix and a 64 character hex digest", () => {
    expect(signBody(SECRET, body)).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it("rejects a tampered body", () => {
    const tampered = new TextEncoder().encode('{"action":"closed"}');
    expect(verifySignature(SECRET, tampered, signBody(SECRET, body))).toBe(false);
  });

  it("rejects a signature made with another secret", () => {
    expect(verifySignature(SECRET, body, signBody("another-secret-value", body))).toBe(false);
  });

  it("rejects a missing header, an empty secret and a header of the wrong length", () => {
    expect(verifySignature(SECRET, body, null)).toBe(false);
    expect(verifySignature(SECRET, body, undefined)).toBe(false);
    expect(verifySignature(SECRET, body, "")).toBe(false);
    expect(verifySignature("", body, signBody(SECRET, body))).toBe(false);
    expect(verifySignature(SECRET, body, "sha256=abc")).toBe(false);
  });

  it("rejects the old SHA-1 header alone", () => {
    expect(verifySignature(SECRET, body, "sha1=7d38cdd689735b008b3c702edd92eea23791c5f6")).toBe(false);
  });
});
