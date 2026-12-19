import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "manifest.json"), "utf8"),
) as {
  default_permissions: Record<string, string>;
  default_events: string[];
  hook_attributes: { url: string };
};

describe("GitHub App manifest", () => {
  it("asks only for read-only Issues and Metadata", () => {
    expect(manifest.default_permissions).toEqual({ issues: "read", metadata: "read" });
    for (const level of Object.values(manifest.default_permissions)) expect(level).toBe("read");
  });

  it("subscribes only to issues and label events", () => {
    expect([...manifest.default_events].sort()).toEqual(["issues", "label"]);
  });

  it("points the webhook at the site's webhook route", () => {
    expect(manifest.hook_attributes.url.endsWith("/api/github/webhook")).toBe(true);
  });
});
