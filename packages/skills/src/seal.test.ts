import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { blindIndex, open, seal, sealKeysFrom } from "./seal.js";

const keyA = randomBytes(32).toString("base64");
const keyB = randomBytes(32).toString("base64");

describe("field encryption", () => {
  it("round-trips a value and never returns the plaintext in the sealed form", () => {
    const keys = sealKeysFrom(keyA);
    const sealed = seal(keys, JSON.stringify({ skill: "typescript", level: 3 }));
    expect(sealed).not.toContain("typescript");
    expect(JSON.parse(open(keys, sealed))).toEqual({ skill: "typescript", level: 3 });
  });

  it("uses a fresh nonce, so the same value seals differently each time", () => {
    const keys = sealKeysFrom(keyA);
    expect(seal(keys, "x")).not.toBe(seal(keys, "x"));
  });

  it("refuses a value that was changed after sealing", () => {
    const keys = sealKeysFrom(keyA);
    const parts = seal(keys, "level 2").split(".");
    const flipped = Buffer.from(parts[3] as string, "base64url");
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;
    parts[3] = flipped.toString("base64url");
    expect(() => open(keys, parts.join("."))).toThrow();
  });

  it("cannot be opened with another key", () => {
    const sealed = seal(sealKeysFrom(keyA), "level 2");
    expect(() => open(sealKeysFrom(keyB), sealed)).toThrow();
  });

  it("rejects a master key that is not 32 bytes", () => {
    expect(() => sealKeysFrom(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
  });

  it("gives a stable blind index per key, different across keys", () => {
    const a = sealKeysFrom(keyA);
    expect(blindIndex(a, "rust")).toBe(blindIndex(a, "rust"));
    expect(blindIndex(a, "rust")).not.toBe(blindIndex(a, "go"));
    expect(blindIndex(a, "rust")).not.toBe(blindIndex(sealKeysFrom(keyB), "rust"));
  });
});
